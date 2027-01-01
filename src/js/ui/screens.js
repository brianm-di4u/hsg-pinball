// Menus and overlays as DOM (title, settings, help, high scores, pause, game over, initials entry). Keyboard,
// touch and gamepad reachable: every control is a real button; focus moves into each dialog.
import { MODES, LADDER, COMBO_MAX, EB_CAP, DIFFICULTIES } from '../sim/rules.js';
import { BATHHOUSES } from '../sim/table-spa-city.js';
import { FACTS, FACT_WHERE } from '../sim/facts.js';
import { GOALS, RANKS, MODE_NAMES, DAILY_OPTS, shiftDay } from '../progress.js';
import { GOAL_LINE } from './coach.js';
import { KEYS, REBIND, ACTION_NAME, TOUCH_ZONES, keyList, keyName, keyOwner, customKeys } from './input.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// W5-S2-02: shared 2px-stroke Art Deco inline <svg> icon kit (replaces raw Unicode controls & provides the 5-shape playfield insert legend)
const ICO = {
  mute: [20, 'ico-mute', '<path d="M3 9v6h4l5 4V5L7 9H3z" fill="currentColor"/><path class="waves" d="M15.5 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path class="slash" d="M4 4l16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'],
  up: [18, 'ico-up', '<path d="M5 14l7-7 7 7M9 18h6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'],
  down: [18, 'ico-down', '<path d="M5 10l7 7 7-7M9 6h6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'],
  star: [16, 'ico-star', '<polygon points="12,3 14.7,8.7 21,9.5 16.4,13.9 17.6,20.2 12,17.1 6.4,20.2 7.6,13.9 3,9.5 9.3,8.7" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'],
  pip: [14, 'ico-pip', '<circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2"/>'],
  pipOn: [14, 'ico-pip ico-pip-on', '<circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2"/><polygon points="12,8 16,12 12,16 8,12" fill="currentColor"/>'],
  insArrow: [18, 'ico-ins ico-ins-arrow', '<polygon points="20,12 7,18 10,12 7,6" fill="rgba(255,216,119,0.22)" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'],
  insCircle: [18, 'ico-ins ico-ins-circle', '<circle cx="12" cy="12" r="7" fill="rgba(255,216,119,0.22)" stroke="currentColor" stroke-width="2"/>'],
  insStar: [18, 'ico-ins ico-ins-star', '<polygon points="12,3.5 14.5,8.8 20.3,9.6 16.1,13.6 17.1,19.4 12,16.6 6.9,19.4 7.9,13.6 3.7,9.6 9.5,8.8" fill="rgba(255,216,119,0.22)" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'],
  insRect: [18, 'ico-ins ico-ins-rect', '<rect x="3" y="7" width="18" height="10" rx="1.5" fill="rgba(255,216,119,0.22)" stroke="currentColor" stroke-width="2"/>'],
  insTri: [18, 'ico-ins ico-ins-tri', '<polygon points="12,4 20.5,18.5 3.5,18.5" fill="rgba(255,216,119,0.22)" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'],
};
const ico = (name) => {
  const [sz, cls, body] = ICO[name];
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" width="${sz}" height="${sz}" aria-hidden="true">${body}</svg>`;
};
const fmt = (n) => Number(n).toLocaleString('en-US');
const modeTitle = (m) => m.name.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
const DIFF_OPTS = [['easy', 'Easy'], ['standard', 'Standard'], ['expert', 'Expert']];
const DIFF_HINT = {
  easy: 'Easy: a 20 second ball save, five kickbacks a side, a forgiving tilt.',
  standard: 'Standard: a 10 second ball save, one kickback a side.',
  expert: 'Expert: no ball save, no kickbacks, a strict tilt and a stronger nudge.',
};
const DIFF_NAME = { easy: 'Easy', standard: 'Standard', expert: 'Expert' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const niceDate = (k) => MONTHS[+k.slice(5, 7) - 1] + ' ' + +k.slice(8, 10);
// the lines a finished game adds to the game-over and initials screens: a personal best, the rank, the daily table, the goals earned
function summary(res, compact) {
  if (!res) return '';
  if (res.saved === false) {
    return '<div class="summary"><p class="hint warn" id="o-save-warn" role="alert">Could not save this result to browser storage. Try saving again or keep playing locally.</p></div>';
  }
  const names = res.earned.map((id) => (GOALS.find((g) => g.id === id) || {}).name).filter(Boolean);
  const lines = [];
  if (res.newBest) lines.push('<p class="pb"><b>New personal best</b> on the ' + DIFF_NAME[res.diff] + ' table</p>');
  else if (!compact && res.best) lines.push('<p class="small">Your best on the ' + DIFF_NAME[res.diff] + ' table: ' + fmt(res.best) + '</p>');
  if (res.rankUp) lines.push('<p class="pb"><b>Rank up!</b> You are now a ' + esc(res.rank.name) + '</p>');
  else if (!compact) lines.push('<p class="small">Rank: ' + esc(res.rank.name) + (res.rank.next ? ' · ' + fmt(res.rank.toNext) + ' points to ' + esc(res.rank.next) : '') + '</p>');
  if (res.bestWinsNew) lines.push('<p class="pb" id="o-bestwins"><b>Best game:</b> ' + res.bestWins + ' of ' + LADDER.wizardWins + ' modes</p>');   // W6-S2-04: this game came closest to the Valley
  if (res.daily) lines.push('<p class="small">Daily table: best ' + fmt(res.daily.best) + (res.daily.newBest ? ' (new)' : '') + ' · ' + res.daily.streak + (res.daily.streak === 1 ? ' day' : ' days') + ' running</p>');
  if (names.length) lines.push('<p class="small goals-now">' + (names.length === 1 ? 'Goal reached: ' : 'Goals reached: ') + esc(names.join(', ')) + '</p>');
  return '<div class="summary">' + lines.join('') + '</div>';
}

// what this game did, from its own tallies: only the things that happened (S4-04)
function didLine(d) {
  if (!d) return '';
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const parts = [];
  if (d.wins) parts.push(plural(d.wins, 'mode won', 'modes won'));
  if (d.rows) parts.push(plural(d.rows, 'Bathhouse Row', 'Bathhouse Rows'));
  if (d.tower) parts.push('tower level ' + d.tower);
  if (d.skill) parts.push(plural(d.skill, 'skill shot', 'skill shots'));
  if (d.jackpots) parts.push(plural(d.jackpots, 'jackpot', 'jackpots'));
  if (d.valley) parts.push('the Valley of the Vapors');
  if (d.extra) parts.push(plural(d.extra, 'extra ball', 'extra balls'));
  if (d.boils) parts.push(plural(d.boils, 'boil', 'boils'));
  return parts.length ? '<p class="did" id="o-did">This game: ' + parts.join(' · ') + '</p>' : '';
}

// a match (S3-11): the game-over card stamps it and the records count it; a practice game is not recorded, so it is not stamped
const matchStamp = (score, won, practice) => (won && !practice ? `<p class="match-stamp" id="o-stamp" role="status">${ico('star')} MATCH ${ico('star')}<small>${fmt(score)} ends in the match number: added to your records</small></p>` : '');
const matchFoot = (match) => (match == null ? '' : `<p class="small match-foot" id="o-match">Match: a score that ends in ${String(match).padStart(2, '0')} is a match, and is stamped in your records.</p>`);
const DAILY_BTN = '<button type="button" id="b-daily" class="btn">Play today\'s Daily table</button>';

// Optional public High Scores and Share Score via same-origin /play/pinball/ parent (SCORES.md, boards/pinball.json).
// Never derive an online division from Settings or local tabs; never make network calls or persist public data.
const VALID_DATE = /^\d{4}-\d{2}-\d{2}$/;
function isCalendarDate(d) {
  if (typeof d !== 'string' || !VALID_DATE.test(d)) return false;
  const [y, m, day] = d.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, day));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === day;
}
function shareSpec(p) {
  if (!p || typeof p !== 'object' || p.legacy || !p.runId || typeof p.runId !== 'string') return null;
  const value = p.score;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 999999999) return null;
  if (p.daily != null) {
    if (!isCalendarDate(p.daily) || p.balls !== 3 || p.difficulty !== 'standard') return null;
    return { board: 'daily', dimensions: { date: p.daily }, value, runId: p.runId };
  }
  if ((p.balls !== 3 && p.balls !== 5) || !DIFFICULTIES.includes(p.difficulty)) return null;
  return { board: 'table', dimensions: { balls: String(p.balls), difficulty: p.difficulty }, value, runId: p.runId };
}
function openSpec(ctx) {
  if (!ctx) return {};
  if (ctx.daily && isCalendarDate(ctx.daily)) return { board: 'daily', dimensions: { date: ctx.daily } };
  if ((ctx.balls === 3 || ctx.balls === 5) && DIFFICULTIES.includes(ctx.difficulty)) {
    return { board: 'table', dimensions: { balls: String(ctx.balls), difficulty: ctx.difficulty } };
  }
  return {};
}
function createPortalScores(root, app, onClean) {
  const w = root.ownerDocument.defaultView;
  const http = /^https?:$/.test(w.location.protocol);
  const embedded = http && w.parent !== w;
  const direct = http && w.parent === w && w.location.hostname === 'www.hsargames.com' && /^\/g\/pinball(?:\/(?:index\.html)?)?$/.test(w.location.pathname);
  const channel = 'hsg-scores-v1', game = 'pinball';
  let ready = false, open = false, trigger = null, triggerId = null, mount = null;
  const send = (type, fields = {}) => w.parent.postMessage({ channel, game, type, ...fields }, w.location.origin);
  if (embedded) {
    const origin = w.location.origin;
    w.addEventListener('message', ({ source, origin: from, data }) => {
      if (source !== w.parent || from !== origin || !data || typeof data !== 'object' || Array.isArray(data) ||
          data.channel !== channel || data.game !== game || typeof data.type !== 'string') return;
      if (data.type === 'ready' && !ready) {
        ready = true;
        if (mount) mount();
      } else if (data.type === 'closed' && open) {
        open = false;
        root.inert = false;
        app.onPortalClose?.();
        const el = trigger && trigger.isConnected ? trigger : triggerId ? root.querySelector('#' + triggerId) : null;
        trigger = triggerId = null;
        if (el) el.focus({ preventScroll: true });
      }
    });
    const blockKey = (e) => { if (open) { e.preventDefault(); e.stopImmediatePropagation(); } };
    w.addEventListener('keydown', blockKey, true);
    w.addEventListener('keyup', blockKey, true);
    w.addEventListener('keypress', blockKey, true);
    send('hello');
  }
  return {
    get open() { return open; },
    reset() { open = false; trigger = triggerId = mount = null; root.inert = false; },
    mountView(getCtx) {
      if (direct) {
        const menu = root.querySelector('.menu');
        if (!menu || menu.querySelector('#b-high-scores')) return;
        const a = w.document.createElement('a');
        a.id = 'b-high-scores'; a.className = 'btn'; a.href = '/scores/?game=pinball';
        a.textContent = 'Public High Scores';
        menu.append(a);
        return;
      }
      if (!embedded) return;
      mount = () => {
        const menu = root.querySelector('.menu');
        if (!menu || menu.querySelector('#b-high-scores')) return;
        const b = w.document.createElement('button');
        b.type = 'button'; b.id = 'b-high-scores'; b.className = 'btn';
        b.textContent = 'Public High Scores';
        b.onclick = () => {
          if (open || !root.contains(b)) return;
          open = true; trigger = b; triggerId = b.id;
          root.inert = true;
          app.sfx('ui');
          app.onPortalOpen?.();
          send('open', openSpec(getCtx ? getCtx() : null));
        };
        menu.append(b);
        if (open && triggerId === b.id) { trigger = b; root.inert = true; }
      };
      onClean(() => { mount = null; });
      if (ready) mount();
    },
    mountShare(p, busy) {
      if (!embedded) return;
      const spec = shareSpec(p);
      if (!spec) return;
      mount = () => {
        const menu = root.querySelector('.menu');
        if (!menu || menu.querySelector('#b-share-score')) return;
        const b = w.document.createElement('button');
        b.type = 'button'; b.id = 'b-share-score'; b.className = 'btn';
        b.textContent = 'Share Score';
        b.onclick = () => {
          if (open || !root.contains(b) || busy?.()) return;
          open = true; trigger = b; triggerId = b.id;
          root.inert = true;
          app.sfx('ui');
          app.onPortalOpen?.();
          send('share', spec);
        };
        menu.append(b);
        if (open && triggerId === b.id) { trigger = b; root.inert = true; }
      };
      onClean(() => { mount = null; });
      if (ready) mount();
    },
  };
}

export function createScreens(root, app) {
  let current = null;
  // with storage blocked (a private window, site data switched off) nothing the player earns is kept: say so. A save from a newer version of the game
  // is left untouched, so this visit is not saved either: the title says so once, Settings every time it opens
  let newerTold = false;
  const noSave = (id, once = false) => {
    if (app.newerSave()) {
      if (once && newerTold) return '';
      newerTold = true;
      return `<p class="hint warn" id="${id}" role="note">This visit is not being saved: your save comes from a newer version of the game, and it is left as it is.</p>`;
    }
    return app.storageOk() ? '' : `<p class="hint warn" id="${id}" role="note">Progress cannot be saved in this browser: scores and settings will not be kept.</p>`;
  };
  let unbind = null;   // set while Settings waits for a key to bind: takes the listener off again
  let recBack = 'title', recState = null;   // W1-S3-10 / CD-WF5-09 / CD-WF6-32: preserve Records opener, tab, selected date & scroll across rotation/storage refreshes
  const cleanups = [];   // observers/listeners torn down whenever a screen closes or switches
  const onClean = (fn) => cleanups.push(fn);
  const portal = createPortalScores(root, app, onClean);
  const focusStack = [];   // trigger-focus restore stack across modal/submenu transitions (W5-S3-12)
  const FOCUSABLE = 'button:not([disabled]), select:not([disabled]), input:not([disabled]), summary, [href], [tabindex]:not([tabindex="-1"])';
  const isVisible = (n) => !!(n && !n.disabled && !n.closest('[hidden], [inert]') && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden');
  const focusables = () => [...root.querySelectorAll(FOCUSABLE)].filter((n) => n.tabIndex >= 0 && isVisible(n));
  // W5-S3-12: Tab / Shift+Tab focus wrap inside #screens while any modal is open
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || !current || root.hidden) return;
    const list = focusables();
    if (!list.length) return;
    const first = list[0], last = list[list.length - 1], active = document.activeElement;
    if (!list.includes(active)) {
      e.preventDefault();
      if (e.shiftKey) {
        const prev = active && root.contains(active) ? [...list].reverse().find((n) => active.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_PRECEDING) : null;
        (prev || last).focus({ preventScroll: true });
        return;
      }
      const next = (active && root.contains(active) && list.find((n) => active.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)) || first;
      next.focus({ preventScroll: true });
    } else if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus({ preventScroll: true });
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus({ preventScroll: true });
    }
  });
  const pushTrigger = (from, fallbackId = null) => {
    const active = document.activeElement;
    if (from && fallbackId) focusStack.push({ screen: from, id: fallbackId });
    else if (from && active && root.contains(active) && active.id) focusStack.push({ screen: from, id: active.id });
    else if (!from && active && active !== document.body && !root.contains(active)) focusStack.push({ screen: null, el: active });
  };
  const popTrigger = (targetScreen) => {
    for (let i = focusStack.length - 1; i >= 0; i--) {
      if (focusStack[i].screen === targetScreen) return focusStack.splice(i)[0];
    }
    return null;
  };
  // shared flex-body scroll cue + ResizeObserver helper for overflowing dialogs (Settings, Help, Records: W5-S3-05)
  const bindScrollCue = (sec, body, onSync = null) => {
    const sync = () => {
      if (onSync) onSync();
      const ok = body.scrollHeight <= body.clientHeight + 1;
      sec.classList.toggle('fits', ok);
      sec.classList.toggle('at-end', ok || body.scrollTop + body.clientHeight >= body.scrollHeight - 2);
    };
    let raf = 0;
    const deferSync = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; sync(); }); };
    if (window.ResizeObserver) { const ro = new ResizeObserver(deferSync); ro.observe(body); onClean(() => { ro.disconnect(); cancelAnimationFrame(raf); }); }
    body.addEventListener('scroll', sync, { passive: true });
    onClean(() => body.removeEventListener('scroll', sync));
    sync();
    return sync;
  };
  let lastScreen = null;
  const el = (html, opts = {}) => {
    if (unbind) unbind();
    while (cleanups.length) { try { cleanups.pop()(); } catch { /* ignore */ } }
    root.innerHTML = html; root.hidden = !html;
    const st = document.getElementById('stage'); if (st) st.inert = !!html;
    const co = document.getElementById('coach'); if (co) co.inert = !!html;
    if (current !== lastScreen) { lastScreen = current; app.onScreenChange?.(current); }
    if (!html) {
      const back = popTrigger(null);
      focusStack.length = 0;
      if (back && back.el && back.el.isConnected && isVisible(back.el)) back.el.focus({ preventScroll: true });
      return;
    }
    if (portal.open) { root.inert = true; return; }
    if (opts.noFocus) return;
    // W5-S3-12 / CD-WF5-06: restore saved trigger focus when returning to a parent screen; otherwise prioritize visible [autofocus] before first visible focusable
    const restored = opts.restoreId ? root.querySelector('#' + CSS.escape(opts.restoreId)) : null;
    const f = (restored && isVisible(restored) ? restored : null)
      || [...root.querySelectorAll('[autofocus]')].find(isVisible)
      || focusables()[0];
    if (f) f.focus({ preventScroll: true });
  };
  // Back, Done and Resume sound lower than the forward click: the cue is named by the button unless the caller says otherwise (the game-over card's Continue is forward)
  const BACK = ['#b-back', '#b-resume'];
  const on = (sel, fn, cue = BACK.includes(sel) ? 'uiBack' : 'ui') => { const n = root.querySelector(sel); if (n) n.addEventListener('click', (e) => { app.sfx(cue); fn(e); }); };
  // W5-S1-17: 1-tap Mute icon button inside Title and Pause headers (synced with #b-mute and audio.muted)
  const modalMuteHtml = () => {
    const muted = !!(app.isMuted && app.isMuted());
    return `<button type="button" id="b-modal-mute" class="btn icon modal-mute${muted ? ' muted' : ''}" aria-label="${muted ? 'Sound is off: turn it back on' : 'Mute all sound'}" aria-pressed="${muted}" title="Mute (M)">${ico('mute')}</button>`;
  };
  const bindModalMute = () => { const mb = root.querySelector('#b-modal-mute'); if (mb) mb.addEventListener('click', () => { app.toggleMute(); }); };
  // the forward-looking part of a finished game's card (W2-S4-04), shared by the game-over card and the High Scores card a qualifying game ends on (W6-P-N01):
  // the next run's starting mode and closest near-miss, the again label, and whether today's Daily table is still unplayed
  const overHook = (next) => {
    const r = app.runInfo ? app.runInfo() : {};
    const isDaily = !!(r.daily || (app.isDaily && app.isDaily()));
    const P = app.progress ? app.progress() : null;
    const dailyOpen = !isDaily && !!(P && P.daily && (!P.daily.days[P.today] || !P.daily.days[P.today].plays));
    const nextMode = next && MODES[next.modeIndex] ? modeTitle(MODES[next.modeIndex]) : '';
    const nextParts = [];
    if (nextMode) nextParts.push((isDaily ? "Today's daily opens with " : 'Next run opens with ') + nextMode);
    if (next && next.nearMiss) nextParts.push(next.nearMiss);
    const nextHtml = nextParts.length ? `<p class="next-run" id="o-next">${esc(nextParts.join(' · '))}</p>` : '';
    // a Daily dealt on an earlier day (it ended after midnight): Play again deals today's table, so it says so (W6-P-N02)
    const dealtEarlier = isDaily && !!(r.dailyKey && P && P.today && r.dailyKey !== P.today);
    return { isDaily, againLabel: isDaily ? (dealtEarlier ? "Play today's Daily table" : 'Play daily again') : 'Play again', dailyOpen, nextHtml };
  };
  const retrySaveBtn = (r) => (r && r.saved === false && typeof r.retry === 'function' ? '<button type="button" id="b-retry-save" class="btn">Try saving again</button>' : '');
  const wireRetry = (cur, compact, focusSel) => {
    const btn = root.querySelector('#b-retry-save');
    if (!btn || !cur || typeof cur.retry !== 'function') return;
    let activeRes = cur, retrying = false;
    btn.addEventListener('click', () => {
      if (retrying || !btn.isConnected) return;
      retrying = true; app.sfx('ui');
      Promise.resolve(activeRes.retry()).then((nextRes) => {
        retrying = false;
        if (!btn.isConnected) return;
        if (nextRes && nextRes.saved) {
          const box = root.querySelector('.summary');
          if (box) box.outerHTML = summary(nextRes, compact);
          btn.remove();
          const nextFocus = root.querySelector(focusSel);
          if (nextFocus) nextFocus.focus({ preventScroll: true });
          const names = (nextRes.earned || []).map((id) => (GOALS.find((g) => g.id === id) || {}).name).filter(Boolean);
          app.announce(names.length ? 'Result saved. Goal reached: ' + names.join(', ') + '.' : 'Result saved.', 'prio');
        } else {
          if (nextRes && nextRes.retry) activeRes = nextRes;
          const warn = root.querySelector('#o-save-warn');
          if (warn) warn.textContent = 'Still could not save this result. Try again or keep playing locally.';
          btn.focus({ preventScroll: true });
        }
      });
    });
  };
  // a destructive button (W5-S5-05 / W5-P-N04): first tap arms with coral warning styling and an explicit #live announcement;
  // stays armed for >=6 s (6.5 s) or until blur, Escape, or screen close (pausing countdown while tab is hidden); second tap confirms.
  const CONFIRM_MS = 6500;
  const confirmOn = (sel, fn, doneCue = 'ui', prompt = 'Tap again to confirm') => {
    const n = root.querySelector(sel); if (!n) return;
    let savedHtml = n.innerHTML, timer = 0, armed = false, armedEnd = 0, remaining = 0;
    const disarm = (say = false) => {
      if (!armed) return;
      clearTimeout(timer); timer = 0; armed = false; armedEnd = 0; remaining = 0;
      n.innerHTML = savedHtml;
      n.classList.remove('armed', 'armed-paused');
      n.style.removeProperty('--confirm-ms');
      if (say && app.announce) app.announce('Cancelled', 'flush');
    };
    const onEsc = (e) => {
      if (!armed || e.code !== 'Escape') return;
      e.preventDefault(); e.stopImmediatePropagation();
      disarm(true);
    };
    const onVis = () => {
      if (!armed) return;
      n.classList.toggle('armed-paused', document.hidden);
      if (document.hidden) {
        if (timer) { remaining = Math.max(50, armedEnd - performance.now()); clearTimeout(timer); timer = 0; }
      } else if (!timer && remaining > 0) {
        armedEnd = performance.now() + remaining;
        timer = setTimeout(() => disarm(false), remaining);
      }
    };
    window.addEventListener('keydown', onEsc, true);
    document.addEventListener('visibilitychange', onVis);
    n.addEventListener('blur', () => disarm(false));
    onClean(() => { clearTimeout(timer); timer = 0; armed = false; window.removeEventListener('keydown', onEsc, true); document.removeEventListener('visibilitychange', onVis); });
    n.addEventListener('click', () => {
      app.sfx(armed ? doneCue : 'uiWarn');
      if (armed) { disarm(false); fn(); return; }
      savedHtml = n.innerHTML;
      armed = true;
      n.textContent = prompt;
      n.style.setProperty('--confirm-ms', CONFIRM_MS + 'ms');
      n.classList.add('armed');
      if (app.announce) app.announce(prompt, 'flush');
      remaining = CONFIRM_MS;
      armedEnd = performance.now() + CONFIRM_MS;
      timer = setTimeout(() => disarm(false), CONFIRM_MS);
    });
  };

  const hapticsHint = () => (app.reducedMotion && app.reducedMotion() ? 'Off while Motion is Reduced.' : '');
  const S = {
    get sharing() { return portal.open; },
    get current() { return current; },
    get capturingKey() { return !!unbind; },
    close() { portal.reset(); current = null; el(''); },
    title() {
      const prev = current;
      const restore = prev && prev !== 'title' && prev !== 'pause' && prev !== 'over' && prev !== 'entry' ? popTrigger('title') : null;
      if (!restore) focusStack.length = 0;
      if (!prev) pushTrigger(null);
      current = 'title';
      const P = app.progress();
      const diff = app.settings.difficulty;
      const res = app.resumeInfo ? app.resumeInfo() : null;
      const resTag = res ? (res.daily ? 'Daily' : res.practice ? 'Practice' : DIFF_NAME[res.difficulty] || 'Standard') : '';
      const hasRes = !!res;
      const ruleChips = [];
      if (app.settings.balls === 5) ruleChips.push('5-BALL');
      if (app.settings.practice) ruleChips.push('PRACTICE · UNRANKED');
      const playTerms = (d) => `${DIFF_NAME[d]} · ${app.settings.balls}-ball${app.settings.practice ? ' · Practice' : ''}`;
      const playLive = (d) => `Play: ${DIFF_NAME[d]} table · ${app.settings.balls}-ball${app.settings.practice ? ' · Practice (unranked)' : ''}`;
      const dailyTerms = `${DIFF_NAME[DAILY_OPTS.difficulty]} · ${DAILY_OPTS.balls}-ball`;
      // W6-S5-03 / W2-S4-03: the difficulty pill is the setting Play uses (the Daily deals its own fixed rules from DAILY_OPTS), so Play and Daily
      // each state their resolved terms visibly and accessibly on the button before commit; the pill stays one row (CD-WF5-01) with 'Table:' caption
      el(`<section class="screen title" role="dialog" aria-modal="true" aria-labelledby="t-h">
        ${modalMuteHtml()}
        <div class="title-art" aria-hidden="true"></div>
        <h1 id="t-h"><span class="t-small">Spa City</span><span class="t-big">Pinball</span></h1>
        <p class="tag">Bathhouse Row · Hot Springs, Arkansas</p>
        <p class="goal-line" id="t-goal">${GOAL_LINE}</p>
        <div class="menu">
          ${hasRes ? `<button type="button" id="b-continue" class="btn primary" autofocus>Continue game<span class="btn-meta"> · Ball ${res.player.ball} · ${fmt(res.player.score)} · ${esc(resTag)}</span></button>` : ''}
          <button type="button" id="b-play" class="btn t-start${hasRes ? '' : ' primary'}"${hasRes ? '' : ' autofocus'}><span class="t-act-lbl">Play</span> <span class="btn-meta t-act-meta" id="t-play-meta">${playTerms(diff)}</span></button>
          <button type="button" id="b-daily" class="btn t-start"><span class="t-act-lbl">Daily table</span> <span class="btn-meta t-act-meta" id="t-daily-meta">${dailyTerms}</span></button>
          <div class="t-diff-row" id="t-diff-row"><span class="t-diff-cap" id="t-diff-cap" aria-hidden="true">Table:</span><div class="seg seg3 t-diff" id="t-diff" role="group" aria-label="Table difficulty"><span class="sr-only" id="t-diff-live">${playLive(diff)}</span>${DIFF_OPTS.map(([k, name]) => `<button type="button" class="btn sm${k === diff ? ' is-on' : ''}" data-tdiff="${k}" aria-pressed="${k === diff}">${name}</button>`).join('')}</div></div>
          <div class="pair"><button type="button" id="b-scores" class="btn">High scores</button><button type="button" id="b-records" class="btn">Records</button></div>
          <div class="pair"><button type="button" id="b-help" class="btn">How to play</button><button type="button" id="b-settings" class="btn">Settings</button></div>
          <button type="button" id="b-credits" class="btn">Credits</button>
        </div>
        ${ruleChips.length ? `<div class="t-rules" id="t-rules"><button type="button" id="b-rules-chip" class="btn sm t-rules-chip" aria-label="Change active table rules in Settings">${ruleChips.join(' · ')}</button></div>` : ''}
        <p class="hint">${app.touch ? 'Tap lower left or right to flip · top nudges · hold Launch to plunge' : customKeys() ? `${keyName(KEYS.flipL[0])} and ${keyName(KEYS.flipR[0])} to flip · hold ${keyName(KEYS.plunge[0])} to plunge` : 'Z and / (or Shift) to flip · hold Space to plunge'}</p>
        ${noSave('t-nosave', true)}
        <p class="hint" id="t-rank">Rank: ${esc(P.rank.name)}${P.stats.bestWins ? ` · Best game: ${P.stats.bestWins} of ${LADDER.wizardWins} modes` : ''}${P.daily.days[P.today] ? ' · daily played today' : ' · today\'s daily table is waiting'}</p>
      </section>`, { restoreId: restore && restore.id });
      const diffBtns = [...root.querySelectorAll('[data-tdiff]')];
      const diffLive = root.querySelector('#t-diff-live');
      for (const b of diffBtns) b.addEventListener('click', () => {
        app.sfx('ui');
        const k = b.dataset.tdiff;
        app.applySettings({ difficulty: k });
        if (diffLive) diffLive.textContent = playLive(k);
        const pm = root.querySelector('#t-play-meta');
        if (pm) pm.textContent = playTerms(k);
        for (const q of diffBtns) { const isOn = q.dataset.tdiff === k; q.classList.toggle('is-on', isOn); q.setAttribute('aria-pressed', String(isOn)); }
      });
      on('#b-continue', () => app.chooseGame(res, 'continue'));
      if (hasRes) {
        confirmOn('#b-play', () => app.chooseGame(res, 'play'), 'ui', 'Tap again — replaces saved game');
        confirmOn('#b-daily', () => app.chooseGame(res, 'daily'), 'ui', 'Tap again — replaces saved game');
      } else {
        on('#b-play', () => app.chooseGame(res, 'play'));
        on('#b-daily', () => app.chooseGame(res, 'daily'));
      }
      on('#b-rules-chip', () => S.settings('title', app.settings.practice ? '#s-practice' : '#s-balls'));
      on('#b-credits', () => S.credits('title'));
      on('#b-records', () => S.records('title', 'b-records'));
      on('#b-help', () => S.help('title'));
      on('#b-scores', () => S.scores('title'));
      on('#b-settings', () => S.settings('title'));
      portal.mountView(() => (app.settings.practice ? null : { balls: app.settings.balls, difficulty: app.settings.difficulty }));
      bindModalMute();
    },
    // who made it and where the facts come from: only what the game's own About text and the research notes already say (S4-04)
    credits(back) {
      if (current === 'title' || current === 'pause') pushTrigger(current);
      current = 'credits';
      el(`<section class="screen dialog" role="dialog" aria-modal="true" aria-labelledby="c-h">
        <h2 id="c-h">Credits</h2>
        <div class="credits">
          <p><b>Spa City Pinball</b> is an original game in the open-source Hot Springs Games collection (MIT licence).</p>
          <p>The table, the sounds and the music are made in code. Nothing is loaded from the network.</p>
          <p id="c-art">Art: 3D block-outs painted with AI image tools for this game.</p>
          <p id="c-font">Headings are set in Rokkitt Bold, under the SIL Open Font License.</p>
          <p>The town facts come from the collection's research notes, with "about" or "reportedly" where sources disagree.</p>
          <p>Real places appear as historical setting. There is no affiliation with, or endorsement by, any business. Horses, riders and characters are fictional.</p>
        </div>
        <div class="menu"><button type="button" id="b-back" class="btn primary" autofocus>Back</button></div>
      </section>`);
      on('#b-back', () => (back === 'pause' ? S.pause() : S.title()));
    },
    // note: a line under the run's details (the Android Back guard's 'Go back again to leave the table.')
    pause(note = '') {
      const prev = current;
      const restore = prev === 'settings' || prev === 'help' || prev === 'credits' || prev === 'records' ? popTrigger('pause') : null;
      if (!prev) pushTrigger(null);
      current = 'pause';
      const r = app.runInfo ? app.runInfo() : { ball: 1, balls: 3, daily: false, practice: false, difficulty: 'standard', score: 0 };
      const hasRes = app.canContinue();
      const quitPrompt = r.ball === 1 && !hasRes ? 'Tap again to quit — loses Ball 1 run' : hasRes ? 'Tap again to quit — loses current ball' : 'Tap again to quit — loses this game';
      const pill = r.daily ? '<span class="run-badge daily">DAILY</span>' : r.practice ? '<span class="run-badge practice">PRACTICE · UNRANKED</span>' : r.difficulty !== 'standard' ? `<span class="run-badge diff">${DIFF_NAME[r.difficulty].toUpperCase()}</span>` : '';
      el(`<section class="screen dialog" role="dialog" aria-modal="true" aria-labelledby="p-h">
        ${modalMuteHtml()}
        <h2 id="p-h">Paused</h2>
        <p class="pause-meta" id="p-meta">${pill}<span>Ball ${r.ball} of ${r.balls} · ${DIFF_NAME[r.difficulty] || 'Standard'}</span></p>
        ${note ? `<p class="back-note" id="p-back">${esc(note)}</p>` : ''}
        <p class="small goal-line">${GOAL_LINE}</p>
        <div class="menu">
          <button type="button" id="b-resume" class="btn primary" autofocus>Resume</button>
          <button type="button" id="b-help" class="btn">How to play</button>
          <button type="button" id="b-settings" class="btn">Settings</button>
          <button type="button" id="b-restart" class="btn">Restart game</button>
          <button type="button" id="b-quit" class="btn">Quit to title</button>
        </div>
      </section>`, { restoreId: restore && restore.id });
      on('#b-resume', () => app.resume());
      on('#b-help', () => S.help('pause'));
      on('#b-settings', () => S.settings('pause'));
      confirmOn('#b-restart', () => app.restart(), 'ui', 'Tap again to restart — loses this game');
      confirmOn('#b-quit', () => app.quit(), 'uiBack', quitPrompt);   // the second tap leaves the game: a back sound
      portal.mountView(() => (r.daily ? { daily: r.dailyKey } : r.practice ? null : { balls: r.balls, difficulty: r.difficulty }));
      bindModalMute();
    },
    settings(back, focusSel = null) {
      if (current === 'title' || current === 'pause') pushTrigger(current);
      current = 'settings';
      const s = app.settings;
      const pct = (val) => Math.round(Number(val) * 100) + '%';
      // the keyboard rows: each action shows its keys, and a press on the button waits for the key to use instead
      const keyFields = () => `${REBIND.map((a) => `<div class="row"><span>${ACTION_NAME[a]}</span><button type="button" class="btn sm keybtn" data-act="${a}" aria-label="${ACTION_NAME[a]}: ${esc(keyList(a))}. Press to choose another key.">${esc(keyList(a))}</button></div>`).join('')}
          <div class="row"><span>Default keys</span><button type="button" id="s-keys-reset" class="btn sm">Reset keys</button></div>
          <p class="hint" id="s-keys-hint" aria-live="polite">Pick a key button, then press the new key. Esc cancels.</p>`;
      const keyRows = () => (app.touch
        ? `<details class="disclosure" id="s-keys-wrap"${customKeys() ? ' open' : ''}><summary class="disclosure-sum">Keyboard controls</summary><div class="disclosure-body">${keyFields()}</div></details>`
        : `<h3 class="sub">Keys</h3>${keyFields()}`);
      const opt = (id, label, vals, cur, desc = '') => `<label class="row"><span>${label}</span><select id="${id}"${desc ? ` aria-describedby="${desc}"` : ''}>${vals.map(([v, t]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
      const rangeRow = (id, label, val) => `<label class="row"><span>${label}</span><span class="range-wrap"><input id="${id}" type="range" min="0" max="1" step="0.05" value="${val}" style="--pct:${pct(val)}" aria-valuetext="${pct(val)}"><output for="${id}" id="${id}-out" class="range-out">${pct(val)}</output></span></label>`;
      el(`<section class="screen dialog scroll-dialog settings-screen" role="dialog" aria-modal="true" aria-labelledby="s-h">
        <h2 id="s-h" tabindex="-1" autofocus>Settings</h2>
        ${noSave('s-nosave')}
        <div class="form">
          <h3 class="sub">Audio</h3>
          ${opt('s-sound', 'Sound effects', [[1, 'On'], [0, 'Off']], +s.sound)}
          ${opt('s-music', 'Music', [[1, 'On'], [0, 'Off']], +s.music)}
          ${opt('s-ambience', 'Ambience', [[1, 'On'], [0, 'Off']], +s.ambience)}
          ${rangeRow('s-vol', 'Master volume', s.volume)}
          ${rangeRow('s-sfxvol', 'Effects volume', s.sfxVol)}
          ${rangeRow('s-musvol', 'Music volume', s.musicVol)}
          ${rangeRow('s-ambvol', 'Ambience volume', s.ambienceVol)}
          <h3 class="sub">Table &amp; Rules</h3>
          ${opt('s-difficulty', 'Table difficulty', DIFF_OPTS, s.difficulty, 's-diff-hint')}
          <p class="hint" id="s-diff-hint" aria-live="polite">${DIFF_HINT[s.difficulty]}${back === 'pause' ? ' Applies to the next game.' : ''}</p>
          ${opt('s-balls', 'Balls per game', [[3, '3'], [5, '5']], s.balls, back === 'pause' ? 's-balls-hint' : '')}
          ${back === 'pause' ? '<p class="hint" id="s-balls-hint">Applies to the next game.</p>' : ''}
          ${opt('s-practice', 'Practice (endless ball save)', [[0, 'Off'], [1, 'On']], +s.practice, back === 'pause' ? 's-practice-hint' : '')}
          ${back === 'pause' ? '<p class="hint" id="s-practice-hint">Applies to the next game.</p>' : ''}
          <h3 class="sub">Display &amp; Accessibility</h3>
          ${opt('s-motion', 'Motion', [['auto', 'Follow system'], ['full', 'Full'], ['reduced', 'Reduced']], s.motion)}
          ${opt('s-tier', 'Graphics quality', [['auto', 'Automatic'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low'], ['2d', 'Flat 2D']], s.tier)}
          ${opt('s-glow', 'Ball highlight', [[1, 'On'], [0, 'Off']], +s.ballGlow)}
          ${typeof navigator.vibrate === 'function' || typeof navigator.getGamepads === 'function' ? opt('s-haptics', 'Vibration', [[1, 'On'], [0, 'Off']], +s.haptics, 's-haptics-hint') + `<p class="hint" id="s-haptics-hint" aria-live="polite">${hapticsHint()}</p>` : ''}
          ${matchMedia('(max-aspect-ratio: 4 / 5)').matches ? '' : opt('s-callouts', 'Callouts on the table', [[1, 'On'], [0, 'Off']], +s.callouts)}
          ${opt('s-rim', 'Lit inserts', [[0, 'Normal'], [1, 'High contrast: white rim']], +s.litRim)}
          ${opt('s-text', 'Text size', [[1, 'Normal'], [1.15, 'Large'], [1.3, 'Larger']], s.textScale)}
          ${document.fullscreenEnabled ? '<div class="row"><span>Full screen</span><button type="button" id="s-full" class="btn sm" aria-pressed="' + !!document.fullscreenElement + '">' + (document.fullscreenElement ? 'Leave full screen' : 'Go full screen') + '</button></div>' : ''}
          <div class="row"><span>First-game tips</span><button type="button" id="s-tips" class="btn sm">Show tips again</button></div>
          <p class="hint" id="s-tips-hint" aria-live="polite">${s.tipsSeen ? '' : 'The tips will show on the next ball.'}</p>
          ${keyRows()}
        </div>
        <div class="menu"><button type="button" id="b-back" class="btn primary">Done</button></div>
      </section>`);
      const sec = root.querySelector('.screen'), form = root.querySelector('.form');
      const syncScroll = bindScrollCue(sec, form);
      const keysWrap = root.querySelector('#s-keys-wrap');
      if (keysWrap) keysWrap.addEventListener('toggle', syncScroll);
      const syncRange = (inp) => {
        const p = pct(inp.value);
        inp.style.setProperty('--pct', p);
        inp.setAttribute('aria-valuetext', p);
        const out = root.querySelector('#' + inp.id + '-out');
        if (out) out.textContent = p;
      };
      const read = () => {
        const v = (id) => root.querySelector(id).value;
        app.applySettings({ sound: v('#s-sound') === '1', music: v('#s-music') === '1', ambience: v('#s-ambience') === '1', volume: +v('#s-vol'), sfxVol: +v('#s-sfxvol'), musicVol: +v('#s-musvol'), ambienceVol: +v('#s-ambvol'), motion: v('#s-motion'),
          balls: +v('#s-balls'), difficulty: v('#s-difficulty'), practice: v('#s-practice') === '1', tier: v('#s-tier'), textScale: +v('#s-text'), ballGlow: v('#s-glow') === '1', litRim: v('#s-rim') === '1', haptics: root.querySelector('#s-haptics') ? v('#s-haptics') === '1' : app.settings.haptics,
          callouts: root.querySelector('#s-callouts') ? v('#s-callouts') === '1' : app.settings.callouts });
      };
      let lastPreview = -Infinity;
      root.querySelectorAll('input[type="range"]').forEach((inp) => {
        inp.addEventListener('input', () => {
          syncRange(inp);
          read();
          const tNow = performance.now();
          if (tNow - lastPreview >= 180) { lastPreview = tNow; app.sfx('uiStep'); }
        });
        inp.addEventListener('change', () => syncRange(inp));
      });
      const hint = root.querySelector('#s-keys-hint');
      const showKeys = () => root.querySelectorAll('.keybtn').forEach((b) => { b.classList.remove('listening'); b.textContent = keyList(b.dataset.act); b.setAttribute('aria-label', ACTION_NAME[b.dataset.act] + ': ' + keyList(b.dataset.act) + '. Press to choose another key.'); });
      root.querySelectorAll('.keybtn').forEach((btn) => btn.addEventListener('click', () => {
        app.sfx('ui');
        if (unbind) unbind();
        const a = btn.dataset.act;
        btn.classList.add('listening');
        btn.textContent = 'Press a key'; hint.textContent = 'Press the key for ' + ACTION_NAME[a].toLowerCase() + '. Esc cancels.';
        const fn = (e) => {
          if (e.repeat || e.code === 'Tab') { if (e.code === 'Tab') unbind(); return; }
          e.preventDefault(); e.stopImmediatePropagation();
          if (e.code === 'Escape') { unbind(); hint.textContent = 'Cancelled. Keys are as they were.'; return; }
          const owner = keyOwner(e.code);
          if (owner && owner !== a) { hint.textContent = keyName(e.code) + ' already works the ' + ACTION_NAME[owner].toLowerCase() + '. Press another key.'; return; }
          app.applySettings({ keys: { ...(app.settings.keys || {}), [a]: e.code } });
          unbind(); hint.textContent = ACTION_NAME[a] + ' is now ' + keyName(e.code) + '.';
        };
        unbind = () => { window.removeEventListener('keydown', fn, true); unbind = null; showKeys(); };
        window.addEventListener('keydown', fn, true);
      }));
      on('#s-keys-reset', () => { app.applySettings({ keys: undefined }); showKeys(); hint.textContent = 'The keys are back to the usual ones.'; });
      on('#s-full', () => {
        const b = root.querySelector('#s-full'), enter = !document.fullscreenElement;
        Promise.resolve(enter ? document.documentElement.requestFullscreen() : document.exitFullscreen()).then(() => { b.textContent = enter ? 'Leave full screen' : 'Go full screen'; b.setAttribute('aria-pressed', String(enter)); }, () => { b.textContent = 'Full screen is not available here'; });
      });
      on('#s-tips', () => { app.showTipsAgain(); root.querySelector('#s-tips-hint').textContent = 'The tips will show on the next ball.'; });
      root.querySelectorAll('select').forEach((n) => n.addEventListener('change', () => { app.sfx('uiStep'); read(); }));
      root.querySelectorAll('input').forEach((n) => n.addEventListener('change', read));
      root.querySelector('#s-difficulty').addEventListener('change', (e) => { root.querySelector('#s-diff-hint').textContent = DIFF_HINT[e.target.value] + (back === 'pause' ? ' Applies to the next game.' : ''); });
      on('#b-back', () => { read(); back === 'pause' ? S.pause() : S.title(); });
      if (focusSel) { const target = root.querySelector(focusSel); if (target) target.focus({ preventScroll: false }); }
    },
    // W6-S5-06: vibration is motion's (WF-4 section 2.3), so Settings says it is off while Motion is Reduced, the system's request included, and keeps the player's choice; main.js calls this whenever the motion changes
    syncMotion() { const h = root.querySelector('#s-haptics-hint'); if (h) h.textContent = hapticsHint(); },
    // the gamepad in a menu: up and down move between controls, left and right switch tabs or change a list/slider, LB/RB and right stick scroll .cols/.form, A presses
    navigate(cmd) {
      const body = root.querySelector('.cols, .form');
      if (cmd === 'lb' || cmd === 'rb') {
        if (body && body.scrollHeight > body.clientHeight + 1) body.scrollTop += (cmd === 'rb' ? 1 : -1) * Math.max(120, Math.round(body.clientHeight * 0.55));
        return;
      }
      const all = [...root.querySelectorAll('button, select, input, summary')].filter((n) => !n.disabled && isVisible(n) && !(n.getAttribute('role') === 'tab' && n.getAttribute('aria-selected') === 'false'));
      if (!all.length) return;
      const at = all.indexOf(document.activeElement), a = all[at];
      if (cmd === 'ok') { if (a && (a.tagName === 'BUTTON' || a.tagName === 'SUMMARY')) a.click(); else if (!a) all[0].focus({ preventScroll: true }); return; }
      if ((cmd === 'left' || cmd === 'right') && a && a.getAttribute('role') === 'tab') {
        const tl = a.closest('[role="tablist"]');
        const tabs = tl ? [...tl.querySelectorAll('[role="tab"]')].filter(isVisible) : [];
        if (tabs.length > 1) {
          const idx = tabs.indexOf(a), next = tabs[(idx + (cmd === 'right' ? 1 : -1) + tabs.length) % tabs.length];
          next.focus({ preventScroll: true });
          next.click();
          return;
        }
      }
      if ((cmd === 'left' || cmd === 'right') && a && (a.tagName === 'SELECT' || a.type === 'range')) {
        const d = cmd === 'left' ? -1 : 1;
        if (a.tagName === 'SELECT') { const i = Math.max(0, Math.min(a.options.length - 1, a.selectedIndex + d)); if (i !== a.selectedIndex) { a.selectedIndex = i; a.dispatchEvent(new Event('change', { bubbles: true })); } }
        else { if (d < 0) a.stepDown(); else a.stepUp(); a.dispatchEvent(new Event('input', { bubbles: true })); a.dispatchEvent(new Event('change', { bubbles: true })); }
        return;
      }
      const d = cmd === 'up' || cmd === 'left' ? -1 : 1, n = all[(at < 0 ? (d > 0 ? 0 : all.length - 1) : (at + d + all.length) % all.length)];
      if (n !== a) app.sfx('uiFocus');
      n.focus({ preventScroll: false });
    },
    scrollMenu(dy) {
      const body = root.querySelector('.cols, .form');
      if (body && body.scrollHeight > body.clientHeight + 1) body.scrollTop += dy;
    },
    help(back) {
      if (current === 'title' || current === 'pause') pushTrigger(current);
      current = 'help';
      const kbRows = `
              <tr><th>Left flipper</th><td>${keyList('flipL')}</td></tr>
              <tr><th>Right flipper</th><td>${keyList('flipR')}</td></tr>
              <tr><th>Plunger</th><td>Hold ${keyList('plunge')}, then release (longer = stronger). A quick tap launches.</td></tr>
              <tr><th>Nudge</th><td>${keyList('nudgeL')} (left) · ${keyList('nudgeR')} (right) · ${keyList('nudgeU')}. Too many and the table tilts. Keys can be changed in Settings.</td></tr>
              <tr><th>Pause</th><td>Esc · P · the menu button</td></tr>
              <tr><th>Mouse</th><td>Click the lower left or right half of the table to flip. A click in the top part of the table (left, middle for up, or right) or a middle-click nudges; repeated nudges earn tilt warnings, then a tilt.</td></tr>
              <tr><th>Gamepad</th><td>Bumpers or triggers flip, A plunges, Y or a flick of the stick nudges, Start pauses. In menus the D-pad moves, Left/Right switches tabs, LB/RB or right stick scrolls, A presses, B goes back.</td></tr>
              <tr><th>Mute</th><td>M · the speaker button</td></tr>
              <tr><th>Tip</th><td>On Windows, Z and / work best: while one Shift is held, Windows hides the other Shift's release.</td></tr>`;
      const topPct = Math.round(TOUCH_ZONES.nudgeTop * 100), botPct = 100 - topPct;
      const zoneMap = `<figure class="zone-map" id="help-zones" aria-labelledby="hz-cap"><div class="zm-table" style="grid-template-rows:${topPct}% ${botPct}%"><div class="zm-top"><span class="zm-cell zm-nudge" data-zone="nudgeL"><b>Nudge</b><small>Left</small></span><span class="zm-cell zm-nudge" data-zone="nudgeU"><b>Nudge</b><small>Up</small></span><span class="zm-cell zm-nudge" data-zone="nudgeR"><b>Nudge</b><small>Right</small></span></div><div class="zm-bot"><span class="zm-cell zm-flip" data-zone="flipL"><b>Left flip</b><small>${app.touch ? `2 fingers ≤${TOUCH_ZONES.chordMs} ms: nudge L` : 'Lower left'}</small></span><span class="zm-cell zm-flip" data-zone="flipR"><b>Right flip</b><small>${app.touch ? `2 fingers ≤${TOUCH_ZONES.chordMs} ms: nudge R` : 'Lower right'}</small></span></div></div><figcaption class="hint" id="hz-cap">Table zones: top ${topPct}% nudges (left, up, right); lower ${botPct}% flips immediately.</figcaption></figure>`;
      const mq = matchMedia('(max-aspect-ratio: 4 / 5)');
      const tabbed = mq.matches;
      el(`<section class="screen dialog wide" data-tab="a" role="dialog" aria-modal="true" aria-labelledby="h-h">
        <h2 id="h-h">How to play</h2>
        <p class="goal-line"><b>Goal.</b> ${GOAL_LINE}</p>
        <div class="help-tabs" role="tablist" aria-label="Help sections">
          <button type="button" role="tab" id="ht-a" class="btn sm tab active" data-tab="a" aria-selected="true" aria-controls="hp-a">Controls</button>
          <button type="button" role="tab" id="ht-b" class="btn sm tab" data-tab="b" aria-selected="false" aria-controls="hp-b" tabindex="-1">Table and modes</button>
        </div>
        <div class="cols help-cols" tabindex="0" role="region" aria-label="How to play">
          <div class="hp hp-a" id="hp-a"${tabbed ? ' role="tabpanel" aria-labelledby="ht-a"' : ''}>
            <h3>Controls</h3>
            <table class="keys"><tbody>${app.touch ? `
              <tr><th>Flippers</th><td>Tap and hold the lower left or right half of the table.</td></tr>
              <tr><th>Plunger</th><td>Hold Launch, then let go (longer = stronger). A quick tap launches.</td></tr>
              <tr><th>Nudge</th><td>Tap the top part of the table (left, middle for up, or right) with one thumb, or tap two fingers together within ${TOUCH_ZONES.chordMs} ms on one lower side. Repeated nudges earn tilt warnings, then a tilt.</td></tr>
              <tr><th>Pause</th><td>The menu button</td></tr>
              <tr><th>Mute</th><td>The speaker button</td></tr>` : kbRows}
            </tbody></table>
            ${zoneMap}
            ${app.touch ? `<details class="disclosure" id="h-kb-wrap"><summary class="disclosure-sum">Keyboard, mouse &amp; gamepad</summary><div class="disclosure-body"><table class="keys"><tbody>${kbRows}</tbody></table></div></details>` : ''}
          </div>
          <div class="hp hp-b" id="hp-b"${tabbed ? ' role="tabpanel" aria-labelledby="ht-b"' : ''}>
            <div class="hp-b-table">
              <h3>The table</h3>
              <ul>
                <li><b>Skill shot:</b> plunge into the flashing S·P·A lane. Flippers move the lit lane. Hold ${app.touch ? 'Launch' : esc(keyList('plunge')) + ' (or Launch)'} and let go when the bar reaches the lit lane's mark (soft A to hard S).</li>
                <li><b>S·P·A lanes:</b> light all three for a bonus multiplier (up to 5×).</li>
                <li><b>Thermal springs</b> (pop bumpers, S·P·A and 3-way+ combos) heat up to 143 °F, then boil for 2× playfield points.</li>
                <li><b>Bathhouse Row:</b> hit all eight, ${BATHHOUSES.join(', ')}, to light <b>Grand Soak</b> multiball (a second Row while lit boosts it to 1.5×). In Grand Soak every house is a jackpot, and all eight light the <b>Super Jackpot</b> at the Vapors.</li>
                <li><b>Mountain Tower ramp:</b> each ramp lights a lock and every 3 raise the tower.</li>
                <li><b>The Arlington:</b> lock 3 balls for <b>Arlington Multiball</b>. Jackpots on the ramp grow with Tower level; Central Avenue orbit or Reserve Street relights the jackpot, and stacking a mode with multiball adds 50% to mode steps. Dropping to one ball in Arlington or Grand Soak gives 10 seconds to shoot the Arlington or the Vapors to restart it once. In a mode it counts too, and its arrow lights: double in Derby Day, a bath in Bathhouse Soak, a lead in the Raid, a ramp in Tower Climb, either side in the Tub Race and a lap on Coaster Hill. One assist is ready at a time while its arrow is lit; a shot of the mode's own recharges it.</li>
                <li><b>Central Avenue orbit:</b> the spinner fills the Fifth Season meter for an extra ball (or a 50,000 bonus every 300 spins past the cap).</li>
                <li><b>Kickbacks:</b> a ball that rolls down an outlane after the ball save has run out is sent back to the shooter lane, once a side each ball on Standard. Table difficulty in Settings changes how many.</li>
                <li><b>The Vapors</b> scoop starts modes, collects what's lit, or pays a mystery award once lit (Reserve Street, S·P·A, or a 3-way+ combo).</li>
              </ul>
              <h3>Playfield insert shapes</h3>
              <ul class="insert-legend" id="help-legend">
                <li data-shape="arrow">${ico('insArrow')}<span><b>Arrow</b> — lit shot</span></li>
                <li data-shape="circle">${ico('insCircle')}<span><b>Circle</b> — progress &amp; modes</span></li>
                <li data-shape="star">${ico('insStar')}<span><b>Star</b> — award, save or wizard</span></li>
                <li data-shape="rect">${ico('insRect')}<span><b>Bar</b> — bathhouse &amp; heat</span></li>
                <li data-shape="triangle">${ico('insTri')}<span><b>Triangle</b> — bonus multiplier</span></li>
              </ul>
            </div>
            <div class="hp-b-modes">
              <h3>Modes at the Vapors</h3>
              <ol class="modes">${MODES.map((m) => `<li><b>${esc(m.name)}</b>: ${esc(m.goal.toLowerCase())}</li>`).join('')}</ol>
              <p class="ladder" id="help-ladder"><b>Win ${LADDER.ebWins}:</b> light the Extra Ball · <b>Win ${LADDER.wizardWins}:</b> light the Valley of the Vapors · <b>Finish it:</b> next Round</p>
              <p><b>Valley of the Vapors</b>, the wizard mode: all lanes, Lock and Bathhouse Row feed the pot; cash the pot at the Vapors before the balls drain to one; finishing a Row lights a 2× Super Collect. Finish the Valley and the round goes up with higher goals, values and mechanical remixes (shifting Raid targets, boil boosts, reversing Soak).</p>
              <p class="slips-head"><b>If a mode slips away</b></p>
              <ul class="slips" id="help-slips">
                <li>A mode you lose pays a smaller bonus.</li>
                <li>Timing out one shot shy pays a near-miss bonus.</li>
                <li>A lost mode keeps part of its progress when it comes round again.</li>
                <li>If the ball drains in a mode you have made a start on, it waits: the Vapors serves it next, with what you made.</li>
              </ul>
              <p>The bar under the modes counts your wins, and its notch is the extra ball.</p>
              <h3>Scoring</h3>
              <ul id="help-scoring">
                <li><b>Combo:</b> a second big shot (ramp, orbit or Reserve Street, or cashing into the Vapors or Arlington Lock) within 3 seconds pays 20,000 times the chain plus 10,000 for switching sides, up to ${fmt(20000 * COMBO_MAX)} (2× during Boil; 3-way+ heats the springs and lights Mystery).</li>
                <li><b>Modes:</b> every step pays 15,000 or more, and most pay 50,000 to 200,000 more for finishing.</li>
                <li><b>Extra ball:</b> 300 spins fill the Fifth Season meter. At most ${EB_CAP === 2 ? 'two' : EB_CAP} extra balls a game (every 300 spins after pays a 50,000 Fifth Season bonus).</li>
                <li><b>Bonus</b> at the end of each ball: 2,000 a bathhouse, 10,000 a tower level, ${fmt(LADDER.bonusWon)} a mode won (${fmt(LADDER.bonusPlayed)} if only played) and 10 a spin, times the S·P·A multiplier.</li>
                <li><b>Match:</b> a score that ends in the match number is a match, stamped in your records.</li>
                <li><b>Beat the table:</b> once you post a score, the display shows the next high score to pass.</li>
              </ul>
            </div>
          </div>
          <div class="hp hp-c" id="hp-c" role="region" aria-label="About this game">
            <h3>About</h3>${'' /* fact: reserved, older */}
            <p class="small" id="help-about">An original game in the open-source Hot Springs Games collection (MIT). Places are shown as setting only; no affiliation with any business. Facts come from the collection's research notes, with "about" or "reportedly" where sources disagree. Horses, riders and characters are fictional. Hot Springs was set aside by Congress on April 20, 1832, forty years before Yellowstone.</p>
          </div>
        </div>
        <div class="menu"><button type="button" id="b-about" class="btn sm help-about-link" aria-controls="hp-c" aria-expanded="false">About this game</button><button type="button" id="b-back" class="btn primary" autofocus>Back</button></div>
      </section>`);
      // on a phone the help is one section at a time (CSS shows every section on a wider screen): Controls, Table and modes, and About from the footer
      const sec = root.querySelector('.screen'), tabs = [...root.querySelectorAll('.help-tabs [role=tab]')], aboutBtn = root.querySelector('#b-about'), body = root.querySelector('.cols');
      // W5-S5-05: remove tabpanel role when .help-tabs is hidden on wide screens; keep single #hp-b tabpanel on portrait mobile
      const syncHelpAria = () => {
        const isTabbed = mq.matches;
        for (const [id, tabId] of [['#hp-a', 'ht-a'], ['#hp-b', 'ht-b']]) {
          const panel = root.querySelector(id);
          if (!panel) continue;
          if (isTabbed) { panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', tabId); }
          else { panel.removeAttribute('role'); panel.removeAttribute('aria-labelledby'); }
        }
      };
      mq.addEventListener('change', syncHelpAria);
      onClean(() => mq.removeEventListener('change', syncHelpAria));
      // 'Scroll for more' is only said when there is more: a section that fits has nothing under it
      const fits = bindScrollCue(sec, body);
      const kbWrap = root.querySelector('#h-kb-wrap');
      if (kbWrap) kbWrap.addEventListener('toggle', fits);
      const showTab = (id, focus = false) => {
        sec.dataset.tab = id;
        for (const b of tabs) { const on = b.dataset.tab === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; b.classList.toggle('active', on); if (on && focus) b.focus(); }
        if (id === 'c') tabs[0].tabIndex = 0;   // About has no tab of its own: the first tab stays reachable by keyboard
        aboutBtn.setAttribute('aria-expanded', String(id === 'c'));
        body.scrollTop = 0; fits();
      };
      for (const b of tabs) b.addEventListener('click', () => { app.sfx('ui'); showTab(b.dataset.tab); });
      root.querySelector('.help-tabs').addEventListener('keydown', (e) => {
        const k = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!k) return;
        e.preventDefault(); showTab(tabs[(tabs.findIndex((b) => b.dataset.tab === sec.dataset.tab) + k + tabs.length) % tabs.length].dataset.tab, true);
      });
      aboutBtn.addEventListener('click', () => { app.sfx('ui'); showTab(sec.dataset.tab === 'c' ? 'a' : 'c'); });
      fits();
      on('#b-back', () => (back === 'pause' ? S.pause() : S.title()));
    },
    // back 'over': the High Scores card a qualifying game ends on (after the initials). It carries the game-over card's forward hook too (W6-P-N01):
    // the next run's mode and near-miss (#o-next), the Daily table button while today is unplayed, and the match foot
    scores(back, highlight = -1, balls = app.scoresBalls(), diff = app.scoresDiff(), did = null, next = null, match = null, recovered = null) {
      if (back !== 'over' && (current === 'title' || current === 'pause')) pushTrigger(current);
      current = 'scores';
      let curBalls = balls, curDiff = diff;
      const isOver = back === 'over';
      const x = isOver ? overHook(next) : null;
      el(`<section class="screen dialog scores-screen" role="dialog" aria-modal="true" aria-labelledby="hs-h">
        <h2 id="hs-h">High scores</h2>
        ${app.newerSave() ? noSave('hs-nosave') : ''}
        ${isOver ? didLine(did) : ''}
        <div class="pair seg" role="group" aria-label="Length of game">${[3, 5].map((n) => `<button type="button" class="btn sm tab${n === curBalls ? ' active' : ''}" data-balls="${n}" aria-pressed="${n === curBalls}">${n}-ball games</button>`).join('')}</div>
        <div class="seg seg3" role="group" aria-label="Table difficulty">${DIFF_OPTS.map(([k, name]) => `<button type="button" class="btn sm tab${k === curDiff ? ' active' : ''}" data-diff="${k}" aria-pressed="${k === curDiff}">${name}</button>`).join('')}</div>
        <table class="scores" aria-label="High scores"><thead class="sr-only"><tr><th scope="col">Rank</th><th scope="col">Initials</th><th scope="col">Score</th></tr></thead><tbody></tbody></table>
        ${isOver ? x.nextHtml + matchFoot(match) : ''}
        <div class="menu">${isOver ? `<div class="pair"><button type="button" id="b-again" class="btn primary" autofocus>${x.againLabel}</button><button type="button" id="b-back" class="btn">Title</button></div>${x.dailyOpen ? DAILY_BTN : ''}` : '<button type="button" id="b-back" class="btn primary" autofocus>Back</button>'}</div>
      </section>`);
      if (isOver && x.dailyOpen) on('#b-daily', () => app.startDaily());
      portal.mountShare(recovered);
      const tbody = root.querySelector('.scores tbody');
      const ballBtns = [...root.querySelectorAll('[data-balls]')];
      const diffBtns = [...root.querySelectorAll('[data-diff]')];
      const paint = () => {
        const hl = curBalls === balls && curDiff === diff ? highlight : -1;
        tbody.innerHTML = app.scores(curBalls, curDiff).map((r, i) => `<tr class="${i === hl ? 'hl' : ''}"><td>${i + 1}</td><td>${esc(r.initials)}</td><td class="num">${fmt(r.score)}</td></tr>`).join('');
        for (const b of ballBtns) { const on = +b.dataset.balls === curBalls; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); }
        for (const b of diffBtns) { const on = b.dataset.diff === curDiff; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); }
      };
      paint();
      for (const b of ballBtns) b.addEventListener('click', () => { app.sfx('ui'); curBalls = +b.dataset.balls; paint(); });
      for (const b of diffBtns) b.addEventListener('click', () => { app.sfx('ui'); curDiff = b.dataset.diff; paint(); });
      if (back === 'over') on('#b-again', () => app.restart());
      on('#b-back', () => (back === 'over' ? app.quit() : S.title()), back === 'over' ? 'ui' : 'uiBack');
    },
    records(back, openerId = null) {
      const refresh = current === 'records';
      const secItems = (sec, tab) => (sec ? [...sec.querySelectorAll(tab === 'b' ? '.goals li' : tab === 'c' ? '#r-scrapbook li' : 'h3, .cal-wrap')] : []);
      const captureAnchor = (body, tab) => {
        const sec = root.querySelector('#rp-' + tab);
        if (!body || !sec) return null;
        const bTop = body.getBoundingClientRect().top;
        const secTop = sec.getBoundingClientRect().top - bTop + body.scrollTop;
        const rel = Math.max(0, Math.round(body.scrollTop - secTop));
        if (rel <= 8) return { tab, rel: 0, idx: -1, delta: 0 };
        const items = secItems(sec, tab);
        for (let i = 0; i < items.length; i++) {
          const r = items[i].getBoundingClientRect();
          if (r.height > 0 && r.bottom > bTop + 4) return { tab, rel, idx: i, delta: Math.max(0, Math.round(bTop - r.top)) };
        }
        return { tab, rel, idx: -1, delta: 0 };
      };
      const mq = matchMedia('(max-aspect-ratio: 4 / 5)');
      const portrait = mq.matches;
      let prevFocus = null, crossed = false;
      if (!refresh) {
        if (current === 'title' || current === 'pause') pushTrigger(current, openerId);
        recBack = back || 'title';
        recState = { tab: 'a', day: null, scrollTop: 0, portrait, anchor: null, tabFocus: null, newFacts: new Set() };
      } else {
        if (back) recBack = back;
        if (!recState) recState = { tab: 'a', day: null, scrollTop: 0, portrait, anchor: null, tabFocus: null, newFacts: new Set() };
        crossed = recState.portrait !== null && recState.portrait !== portrait;
        const prevSec = root.querySelector('.records-screen'), prevBody = root.querySelector('.records-screen .cols');
        if (prevSec && prevSec.dataset.tab) recState.tab = prevSec.dataset.tab;
        const prevPressed = root.querySelector('.cal-btn[aria-pressed="true"]');
        if (prevPressed) recState.day = prevPressed.dataset.day;
        const act = document.activeElement;
        if (act && root.contains(act)) {
          if (act.matches('.cal-btn[data-day]')) prevFocus = { kind: 'day', day: act.dataset.day };
          else if (act.matches('.rec-tabs [role=tab]')) prevFocus = { kind: 'tab', tab: act.dataset.tab };
          else if (act.matches('.rp[id^="rp-"]')) prevFocus = { kind: 'panel', tab: act.id.slice(3) };
          else if (act.classList.contains('cols')) prevFocus = { kind: 'cols' };
          else if (act.id) prevFocus = { kind: 'id', id: act.id };
        }
        if (prevFocus && prevFocus.kind === 'panel') recState.tab = prevFocus.tab;
        // On breakpoint change, CSS already reflowed before matchMedia 'change' fired: keep the live pre-rotation scroll/anchor.
        if (prevBody && !crossed) {
          recState.scrollTop = prevBody.scrollTop;
          recState.anchor = captureAnchor(prevBody, recState.tab || 'a');
        }
        recState.portrait = portrait;
      }
      current = 'records';
      const P = app.recordsProgress ? app.recordsProgress() : app.progress(), st = P.stats, r = P.rank, d = P.daily;
      const have = (id) => st.earned[id];
      const nGoals = GOALS.filter((g) => have(g.id)).length;
      const factKeys = Object.keys(FACTS), seenFacts = new Set(st.facts || []), nFacts = factKeys.filter((k) => seenFacts.has(k)).length;
      const newFacts = new Set([...(recState.newFacts || []), ...(st.factsNew || [])].filter((k) => seenFacts.has(k)));
      recState.newFacts = newFacts;
      const nNew = newFacts.size;
      const best = (k) => (st.best[k] ? fmt(st.best[k]) : '·');
      const stat = (k, v) => `<tr><th>${k}</th><td>${fmt(v)}</td></tr>`;
      const wins = st.modeWins.reduce((a, b) => a + b, 0);
      const cells = [];
      let anyPlayed = false;
      for (let i = 27; i >= 0; i--) {
        const k = shiftDay(P.today, -i), rec = d.days[k], played = !!(rec && rec.plays > 0);
        const dayNum = +k.slice(8, 10);
        const label = `${niceDate(k)}: ${played ? `${rec.plays} ${rec.plays === 1 ? 'game' : 'games'}, best ${fmt(rec.best)}` : 'not played'}`;
        if (played) {
          anyPlayed = true;
          cells.push(`<li class="on${i === 0 ? ' today' : ''}"><button type="button" class="cal-btn" data-day="${k}" aria-pressed="false" title="${esc(label)}"><span aria-hidden="true">${dayNum}</span><span class="sr-only">${esc(label)}</span></button></li>`);
        } else {
          cells.push(`<li class="${i === 0 ? 'today' : ''}"><span aria-hidden="true">${dayNum}</span><span class="sr-only">${esc(label)}</span></li>`);
        }
      }
      const todayRec = d.days[P.today];
      const activeTab = recState && ['a', 'b', 'c'].includes(recState.tab) ? recState.tab : 'a';
      const tabBtn = (id, label, mark = false) => {
        const onTab = activeTab === id;
        return `<button type="button" role="tab" id="rt-${id}" class="btn sm tab${onTab ? ' active' : ''}${mark ? ' has-new' : ''}" data-tab="${id}" aria-selected="${onTab}" aria-controls="rp-${id}"${onTab ? '' : ' tabindex="-1"'}${mark ? ` title="${label} — ${nNew} new ${nNew === 1 ? 'discovery' : 'discoveries'}"` : ''}>${label}</button>`;
      };
      el(`<section class="screen dialog wide records-screen"${portrait ? ` data-tab="${activeTab}"` : ''} role="dialog" aria-modal="true" aria-labelledby="r-h">
        <h2 id="r-h">Records</h2>
        ${portrait ? `<div class="rec-tabs" role="tablist" aria-label="Records sections">
          ${tabBtn('a', 'Overview')}
          ${tabBtn('b', 'Goals')}
          ${tabBtn('c', 'Scrapbook', nNew > 0 && activeTab !== 'c')}
        </div>` : ''}
        <div class="cols" tabindex="0" role="region" aria-label="Records">
          <div>
            <div class="rp rp-a" id="rp-a" tabindex="-1"${portrait ? ' role="tabpanel" aria-labelledby="rt-a"' : ' role="region" aria-label="Overview"'}>
            ${P.inProgress ? `<p class="small live-note" id="r-live-note">${P.inProgress === 'active' ? 'Includes your game in progress.' : 'Includes your saved game in progress.'}</p>` : ''}
            <h3>Rank</h3>
            <p class="rank-name"><b id="r-rank">${esc(r.name)}</b> <span class="small">(${r.i + 1} of ${RANKS.length})</span></p>
            <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(r.frac * 100)}" aria-valuetext="${Math.round(r.frac * 100)}% of the way to ${esc(r.next || r.name)}" aria-label="Rank progress toward ${esc(r.next || r.name)}"><i style="width:${Math.round(r.frac * 100)}%"></i></div>
            <p class="small">${fmt(st.score)} points in all${r.next ? ' · ' + fmt(r.toNext) + ' to ' + esc(r.next) : ' · the top of the Row'}</p>
            <h3>Best scores</h3>
            <table class="keys"><tbody><tr><th>Easy</th><td>${best('easy')}</td></tr><tr><th>Standard</th><td>${best('standard')}</td></tr><tr><th>Expert</th><td>${best('expert')}</td></tr></tbody></table>
            <h3>Lifetime</h3>
            <table class="keys"><tbody>${stat('Games finished', st.games)}${stat('Matches won', st.matches || 0)}${stat('Modes won', wins)}<tr><th>Best game</th><td id="r-bestwins">${st.bestWins || 0} of ${LADDER.wizardWins} modes</td></tr>${stat('Wizard rounds finished', st.wizards)}${stat('Valley of the Vapors reached', st.mbs[2])}${stat('Arlington Multiballs', st.mbs[0])}${stat('Grand Soaks', st.mbs[1])}${stat('Jackpots', st.jackpots)}${stat('Skill shots', st.skillShots)}${stat('Bathhouse hits', st.baths)}${stat('Bathhouse Rows completed', st.rows)}${stat('Springs boiled', st.boils)}${stat('Extra balls', st.extraBalls)}</tbody></table>
            <h3>Wins by mode</h3>
            <ul class="chips">${MODE_NAMES.map((n, i) => `<li>${n} <b>${st.modeWins[i]}</b></li>`).join('')}</ul>
            <h3>Daily table</h3>
            <p class="small">${todayRec ? 'Today: best ' + fmt(todayRec.best) + ' in ' + todayRec.plays + (todayRec.plays === 1 ? ' game' : ' games') : 'Not played today.'} · ${P.streak} ${P.streak === 1 ? 'day' : 'days'} running · longest ${d.longest}</p>
            <div class="cal-wrap">
              <p class="small cal-detail" id="r-cal-detail" aria-live="polite">${anyPlayed ? 'Select a highlighted day to see its plays and best score.' : ''}</p>
              <ol class="cal" aria-label="The last 28 days of the daily table">${cells.join('')}</ol>
            </div>
            </div>
          </div>
          <div>
            <div class="rp rp-b" id="rp-b" tabindex="-1"${portrait ? ' role="tabpanel" aria-labelledby="rt-b"' : ' role="region" aria-label="Goals"'}>
            <h3>Goals (${nGoals} of ${GOALS.length})</h3>
            <ul class="goals">${GOALS.map((g) => `<li class="${have(g.id) ? 'got' : 'todo'}">${ico(have(g.id) ? 'pipOn' : 'pip')}<b>${esc(g.name)}</b> <span class="small">${have(g.id) ? 'earned ' + niceDate(have(g.id)) : 'not yet'}</span><br><span class="small">${esc(g.text)}</span></li>`).join('')}</ul>
            <p class="small">Practice games are not recorded. Records stay in this browser.</p>
            </div>
            <div class="rp rp-c" id="rp-c" tabindex="-1"${portrait ? ' role="tabpanel" aria-labelledby="rt-c"' : ' role="region" aria-label="Hot Springs Scrapbook"'}>
            <h3>Hot Springs Scrapbook (${nFacts} of ${factKeys.length})</h3>
            <p class="small" id="r-scrapbook-desc">Sourced town facts earned through ranked play, kept here even when another callout takes the display.</p>
            ${nNew ? `<p class="small live-note" id="r-scrapbook-new">${nNew} new ${nNew === 1 ? 'discovery' : 'discoveries'} since your last visit — marked New below.</p>` : ''}
            <ul class="scrapbook" id="r-scrapbook">${factKeys.map((k, i) => seenFacts.has(k) ? `<li class="got${newFacts.has(k) ? ' new' : ''}" data-fact="${k}"${newFacts.has(k) ? ' data-new="1" title="New since your last visit"' : ''}>${ico('pipOn')}<b>${esc(FACTS[k].text)}</b></li>` : `<li class="todo" data-fact="${k}">${ico('pip')}Fact #${i + 1} · not yet discovered · <span class="where">found ${esc(FACT_WHERE[k] || 'in play')}</span></li>`).join('')}</ul>
            </div>
          </div>
        </div>
        <div class="menu"><button type="button" id="b-back" class="btn primary" autofocus>Back</button></div>
      </section>`, { noFocus: refresh });
      const sec = root.querySelector('.screen'), body = root.querySelector('.cols');
      const cal = root.querySelector('.cal');
      const calDetail = root.querySelector('#r-cal-detail');
      const calBtns = [...root.querySelectorAll('.cal-btn')];
      const syncStickyPad = () => {
        const dh = calDetail && calDetail.offsetHeight ? calDetail.offsetHeight + 10 : 12;
        body.style.scrollPaddingTop = dh + 'px';
      };
      const revealCalBtn = (btn) => {
        if (!btn || !isVisible(btn)) return;
        syncStickyPad();
        btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const br = body.getBoundingClientRect(), rb = btn.getBoundingClientRect();
        const dr = calDetail && calDetail.offsetHeight ? calDetail.getBoundingClientRect() : null;
        const minTop = Math.max(br.top + 6, dr && dr.bottom > br.top && dr.top <= br.top + 2 ? dr.bottom + 6 : br.top + 6);
        if (rb.top < minTop) body.scrollTop = Math.max(0, body.scrollTop - Math.ceil(minTop - rb.top));
        else if (rb.bottom > br.bottom - 6) body.scrollTop += Math.ceil(rb.bottom - (br.bottom - 6));
      };
      const fits = bindScrollCue(sec, body, syncStickyPad);
      const trackScroll = () => {
        if (mq.matches !== recState.portrait) return;
        recState.scrollTop = body.scrollTop;
        recState.anchor = captureAnchor(body, recState.tab || 'a');
      };
      body.addEventListener('scroll', trackScroll, { passive: true });
      onClean(() => body.removeEventListener('scroll', trackScroll));
      const onMq = () => { if (current === 'records') S.records(); };
      mq.addEventListener('change', onMq);
      onClean(() => mq.removeEventListener('change', onMq));
      const ackNewFacts = () => { if (newFacts.size && app.markFactsSeen) app.markFactsSeen([...newFacts]); };
      if (portrait) {
        const tabs = [...root.querySelectorAll('.rec-tabs [role=tab]')];
        const showTab = (id, focus = false) => {
          recState.tab = id;
          recState.tabFocus = null;
          recState.anchor = { tab: id, rel: 0, idx: -1, delta: 0 };
          sec.dataset.tab = id;
          for (const b of tabs) { const active = b.dataset.tab === id; b.setAttribute('aria-selected', String(active)); b.tabIndex = active ? 0 : -1; b.classList.toggle('active', active); if (active && focus) b.focus(); }
          if (id === 'c') {
            const cTab = tabs.find((b) => b.dataset.tab === 'c');
            if (cTab) { cTab.classList.remove('has-new'); cTab.removeAttribute('title'); }
            ackNewFacts();
          }
          body.scrollTop = 0; recState.scrollTop = 0; fits();
        };
        for (const b of tabs) b.addEventListener('click', () => { app.sfx('ui'); showTab(b.dataset.tab); });
        root.querySelector('.rec-tabs').addEventListener('keydown', (e) => {
          const k = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
          if (!k) return;
          e.preventDefault(); showTab(tabs[(tabs.findIndex((b) => b.dataset.tab === sec.dataset.tab) + k + tabs.length) % tabs.length].dataset.tab, true);
        });
      }
      if (!portrait || activeTab === 'c') ackNewFacts();
      const showDay = (btn, select) => {
        const k = btn.dataset.day, rec = d.days[k];
        if (!rec || !calDetail) return;
        calDetail.textContent = `${niceDate(k)}: ${rec.plays} ${rec.plays === 1 ? 'game' : 'games'} · best ${fmt(rec.best)}`;
        if (select) {
          recState.day = k;
          for (const q of calBtns) q.setAttribute('aria-pressed', String(q === btn));
        }
        syncStickyPad();
        fits();
      };
      for (const b of calBtns) {
        b.addEventListener('click', () => { app.sfx('uiStep'); recState.tab = 'a'; recState.tabFocus = null; showDay(b, true); revealCalBtn(b); });
        b.addEventListener('focus', () => { recState.tab = 'a'; recState.tabFocus = null; showDay(b, false); });
      }
      if (cal && calBtns.length > 1) {
        cal.addEventListener('keydown', (e) => {
          const cur = document.activeElement, idx = calBtns.indexOf(cur);
          if (idx < 0) return;
          let next = -1;
          if (e.key === 'ArrowRight') next = Math.min(calBtns.length - 1, idx + 1);
          else if (e.key === 'ArrowLeft') next = Math.max(0, idx - 1);
          else if (e.key === 'Home') next = 0;
          else if (e.key === 'End') next = calBtns.length - 1;
          else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            const cols = Math.max(1, getComputedStyle(cal).gridTemplateColumns.split(/\s+/).filter(Boolean).length);
            const step = e.key === 'ArrowDown' ? cols : -cols;
            next = Math.max(0, Math.min(calBtns.length - 1, idx + step));
          }
          if (next < 0) return;
          e.preventDefault();
          const target = calBtns[next];
          target.focus({ preventScroll: true });
          revealCalBtn(target);
        });
      }
      if (recState && recState.day) {
        const selBtn = calBtns.find((b) => b.dataset.day === recState.day);
        if (selBtn) showDay(selBtn, true);
        else recState.day = null;
      }
      if (refresh) {
        let f = null;
        if (prevFocus) {
          if (prevFocus.kind === 'day') {
            f = calBtns.find((b) => b.dataset.day === prevFocus.day && isVisible(b));
            recState.tabFocus = null;
          } else if (prevFocus.kind === 'tab') {
            if (portrait) { f = root.querySelector(`#rt-${prevFocus.tab}`); recState.tabFocus = null; }
            else { f = root.querySelector(`#rp-${prevFocus.tab}`) || body; recState.tabFocus = prevFocus.tab; }
          } else if (prevFocus.kind === 'panel') {
            if (portrait && recState.tabFocus === prevFocus.tab) { f = root.querySelector(`#rt-${prevFocus.tab}`); recState.tabFocus = null; }
            else { f = root.querySelector(`#rp-${prevFocus.tab}`) || body; }
          } else if (prevFocus.kind === 'cols') {
            f = body; recState.tabFocus = null;
          } else if (prevFocus.kind === 'id') {
            f = root.querySelector('#' + CSS.escape(prevFocus.id)); recState.tabFocus = null;
          }
        }
        if (!f || !isVisible(f)) {
          if (activeTab === 'a' && recState.day) f = calBtns.find((b) => b.dataset.day === recState.day && isVisible(b));
          if (!f || !isVisible(f)) f = portrait ? (root.querySelector(`#rt-${activeTab}`) || body) : (root.querySelector(`#rp-${activeTab}`) || body);
          if (!f || !isVisible(f)) f = root.querySelector('#b-back');
        }
        const maxS = Math.max(0, body.scrollHeight - body.clientHeight);
        if (!crossed || (activeTab === 'a' && f && f.classList && f.classList.contains('cal-btn'))) {
          body.scrollTop = Math.min(recState.scrollTop || 0, maxS);
        } else {
          const tSec = root.querySelector('#rp-' + activeTab);
          if (tSec) {
            const bTop = body.getBoundingClientRect().top;
            const secTop = tSec.getBoundingClientRect().top - bTop + body.scrollTop;
            const anc = recState.anchor && recState.anchor.tab === activeTab ? recState.anchor : null;
            const items = anc && anc.idx >= 0 ? secItems(tSec, activeTab) : null;
            if (items && items.length) {
              const item = items[Math.min(anc.idx, items.length - 1)];
              const itemTop = item.getBoundingClientRect().top - bTop + body.scrollTop;
              body.scrollTop = Math.max(0, Math.min(maxS, Math.round(itemTop + Math.max(0, anc.delta || 0))));
            } else {
              body.scrollTop = Math.max(0, Math.min(maxS, Math.round(secTop + (anc ? anc.rel : 0))));
            }
          } else {
            body.scrollTop = Math.min(recState.scrollTop || 0, maxS);
          }
        }
        if (f && f.classList && f.classList.contains('cal-btn') && f.dataset.day !== recState.day) showDay(f, false);
        if (!portal.open && f && isVisible(f)) {
          f.focus({ preventScroll: true });
          if (f.classList && f.classList.contains('cal-btn')) revealCalBtn(f);
        }
      }
      syncStickyPad();
      fits();
      portal.mountView(() => {
        const picked = root.querySelector('.cal-btn[aria-pressed="true"]');
        return picked ? { daily: picked.dataset.day } : { balls: app.scoresBalls(), difficulty: app.scoresDiff() };
      });
      on('#b-back', () => (recBack === 'pause' ? S.pause() : S.title()));
    },
    over(score, match, won, res, practice, did, next = null, finished = null) {
      focusStack.length = 0;
      current = 'over';
      const r = app.runInfo ? app.runInfo() : { balls: 3, daily: false, practice: !!practice, difficulty: (res && res.diff) || 'standard' };
      const { isDaily, againLabel, dailyOpen, nextHtml } = overHook(next);
      const diff = (res && res.diff) || r.difficulty || 'standard';
      const diffName = DIFF_NAME[diff] || 'Standard';
      const balls = r.balls || 3;
      const pill = isDaily
        ? '<span class="run-badge daily">DAILY</span>'
        : practice
          ? '<span class="run-badge practice">PRACTICE · UNRANKED</span>'
          : `<span class="run-badge diff">${diffName.toUpperCase()}</span>`;
      const metaHtml = `<p class="pause-meta" id="o-meta">${pill}<span>${balls}-ball${isDaily || practice ? ' · ' + diffName : ' table'}</span></p>`;
      let hsGapHtml = '';
      if (!practice && app.scores) {
        const tbl = app.scores(balls, diff);
        const cutoff = tbl && tbl.length >= 10 ? tbl[tbl.length - 1].score : 0;
        if (cutoff > 0 && score <= cutoff) {
          hsGapHtml = `<p class="small hs-gap" id="o-hs-gap">${score < cutoff ? fmt(cutoff - score) + ' points below #10 on the ' + diffName + ' table (' + fmt(cutoff) + ')' : 'Tied with #10 on the ' + diffName + ' table (' + fmt(cutoff) + ')'}</p>`;
        }
      }
      el(`<section class="screen dialog" role="dialog" aria-modal="true" aria-labelledby="o-h">
        <div class="title-art" aria-hidden="true"></div>
        <h2 id="o-h">Game over</h2>
        ${metaHtml}
        <p class="big-score">${fmt(score)}</p>
        ${matchStamp(score, won, practice || (res && res.saved === false))}
        ${didLine(did)}
        ${summary(res, false)}
        ${hsGapHtml}
        ${nextHtml}
        ${practice ? '<p class="small">Practice game: not ranked</p>' : ''}
        ${matchFoot(match)}
        <div class="menu">
          <button type="button" id="b-again" class="btn primary" autofocus>${againLabel}</button>
          ${retrySaveBtn(res)}
          ${dailyOpen ? DAILY_BTN : ''}
          <button type="button" id="b-title" class="btn">Title</button>
        </div>
      </section>`);
      wireRetry(res, false, '#b-again');
      if (!practice) portal.mountShare(finished);
      on('#b-again', () => app.restart());
      if (dailyOpen) on('#b-daily', () => app.startDaily());
      on('#b-title', () => app.quit());
    },
    entry(score, done, res, did = null, unsaved = false, recovered = null) {
      focusStack.length = 0;
      // W5-P-N01 / K-07: arrows move slots (← →) and cycle letters (↑ ↓); non-letter, non-arrow flipper keys still cycle cabinet-style (Shift, /)
      const cycleKeys = () => {
        if (!customKeys()) return 'Shift or /';
        const names = [...KEYS.flipL, ...KEYS.flipR].filter((c) => !/^Key[A-Z]$/.test(c) && c !== 'ArrowLeft' && c !== 'ArrowRight').map(keyName);
        return names.length > 1 ? names.slice(0, -1).join(', ') + ' or ' + names[names.length - 1] : names[0] || '';
      };
      current = 'entry';
      const letters = ['A', 'A', 'A'];
      let pos = 0;
      const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ ';
      // CD-WF5-06 / W5-S3-12: render Initials Entry once and patch letter text & .ini.on classes in place so focus and aria-live spans stay intact
      el(`<section class="screen dialog" role="dialog" aria-modal="true" aria-labelledby="e-h">
        <div class="title-art" aria-hidden="true"></div>
        <h2 id="e-h">High score!</h2>
        <p class="big-score">${fmt(score)}</p>
        ${didLine(did)}
        ${summary(res, true)}
        ${res && res.saved !== false ? matchStamp(score, res.matched, false) : ''}
        <p>Enter your initials</p>
        <div class="initials" role="group" aria-label="Initials">${letters.map((l, i) => `<div class="ini ${i === pos ? 'on' : ''}"><button type="button" class="btn sm" data-up="${i}" aria-label="Letter ${i + 1} next">${ico('up')}</button><span aria-live="polite">${l === ' ' ? '_' : l}</span><button type="button" class="btn sm" data-down="${i}" aria-label="Letter ${i + 1} previous">${ico('down')}</button></div>`).join('')}</div>
        <p class="hint" id="e-hint">${app.touch ? 'Tap ▲ and ▼ to pick each letter · tap OK to save' : 'Type your initials, or use ↑ ↓ and ← →' + (cycleKeys() ? ' (' + cycleKeys() + ')' : '') + ' · Enter confirms'}</p>
        <p class="hint warn" id="e-retry" role="alert"></p>
        <div class="menu"><div class="pair"><button type="button" id="b-ok" class="btn primary" autofocus>OK</button>
          <button type="button" id="b-skip-entry" class="btn">Skip initials</button></div>
          ${retrySaveBtn(res)}</div>
      </section>`);
      const iniEls = [...root.querySelectorAll('.initials .ini')];
      const spanEls = [...root.querySelectorAll('.initials .ini span')];
      const sync = () => {
        for (let i = 0; i < 3; i++) {
          const ch = letters[i] === ' ' ? '_' : letters[i];
          if (spanEls[i].textContent !== ch) spanEls[i].textContent = ch;
          iniEls[i].classList.toggle('on', i === pos);
        }
      };
      const cycle = (d) => { letters[pos] = A[(A.indexOf(letters[pos]) + d + A.length) % A.length]; sync(); };
      const move = (d) => { const next = Math.max(0, Math.min(2, pos + d)); if (next !== pos) { pos = next; typedLast = false; app.sfx('uiStep'); sync(); } };
      const ok = root.querySelector('#b-ok'), skip = root.querySelector('#b-skip-entry');
      const alert = root.querySelector('#e-retry');
      alert.hidden = !unsaved;
      if (unsaved) alert.textContent = 'This entry may be lost if you close the game.';
      let busy = false;
      wireRetry(res, true, '#b-ok');
      portal.mountShare(recovered, () => busy);
      const finish = (drop = false) => {
        if (busy || !ok.isConnected) return;
        busy = true;
        done(drop ? null : letters.join('').replace(/ /g, '_'), () => {
          busy = false;
          alert.textContent = 'Score not saved. Try again or skip these initials.';
          alert.hidden = false;
          ok.textContent = 'Try again';
          if (app.touch) root.querySelector('#e-hint').textContent = 'Tap ▲ or ▼ to edit · tap Try again to save';
          ok.focus();
        });
      };
      on('#b-skip-entry', () => finish(true));
      root.querySelectorAll('[data-up]').forEach((b) => b.addEventListener('click', () => { app.sfx('uiStep'); pos = +b.dataset.up; typedLast = false; cycle(1); }));
      root.querySelectorAll('[data-down]').forEach((b) => b.addEventListener('click', () => { app.sfx('uiStep'); pos = +b.dataset.down; typedLast = false; cycle(-1); }));
      on('#b-ok', () => finish());
      // W5-P-N01 / P-N03: dedicated keyboard handling decoupled from raw plunge — ↑/↓ cycle letter, ←/→ move slots 0..2, A-Z types, Backspace steps back, Enter/Space submits only when not on a ▲/▼ button
      let typedLast = false;
      if (S.entryType) window.removeEventListener('keydown', S.entryType, true);
      S.entryType = (e) => {
        if (current !== 'entry') { window.removeEventListener('keydown', S.entryType, true); S.entryType = null; return; }
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === 'ArrowUp') { app.sfx('uiStep'); typedLast = false; cycle(1); }
        else if (e.key === 'ArrowDown') { app.sfx('uiStep'); typedLast = false; cycle(-1); }
        else if (e.key === 'ArrowLeft') { move(-1); }
        else if (e.key === 'ArrowRight') { move(1); }
        else if (e.key === 'Backspace') {
          if (pos === 2 && typedLast) { letters[2] = 'A'; typedLast = false; } else if (pos > 0) { pos--; letters[pos] = 'A'; } else return;
          app.sfx('uiBack');
          sync();
        } else if (e.key === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') {
          const act = document.activeElement;
          if (act && act.tagName === 'BUTTON' && root.contains(act)) return;   // let focused ▲/▼ or OK button activate natively
          if (e.repeat) { e.preventDefault(); e.stopImmediatePropagation(); return; }
          e.preventDefault(); e.stopImmediatePropagation();
          app.sfx('ui'); finish();
          return;
        } else if (/^[a-z]$/i.test(e.key)) {
          if (e.repeat) { e.preventDefault(); e.stopImmediatePropagation(); return; }
          letters[pos] = e.key.toUpperCase();
          if (pos < 2) pos++; else typedLast = true;
          app.sfx('uiStep');
          sync();
        } else return;
        e.preventDefault(); e.stopImmediatePropagation();
      };
      window.addEventListener('keydown', S.entryType, true);
      onClean(() => { if (S.entryType) { window.removeEventListener('keydown', S.entryType, true); S.entryType = null; } S.entryKey = null; S.entryPad = null; });
      S.entryKey = (a) => {
        if (a === 'flipL') { app.sfx('uiStep'); typedLast = false; cycle(-1); }
        else if (a === 'flipR') { app.sfx('uiStep'); typedLast = false; cycle(1); }
      };
      S.entryPad = (cmd) => {
        if (cmd === 'up' || cmd === 'rb') { app.sfx('uiStep'); typedLast = false; cycle(1); }
        else if (cmd === 'down' || cmd === 'lb') { app.sfx('uiStep'); typedLast = false; cycle(-1); }
        else if (cmd === 'left') move(-1);
        else if (cmd === 'right') move(1);
        else if (cmd === 'back') { if (pos > 0) { pos--; typedLast = false; app.sfx('uiBack'); sync(); } }
        else if (cmd === 'ok') {
          const act = document.activeElement;
          if (act && root.contains(act) && (act === skip || act.matches('#b-share-score, #b-retry-save, [data-up], [data-down]'))) act.click();
          else { app.sfx('ui'); finish(); }
        }
      };
    },
  };
  return S;
}
