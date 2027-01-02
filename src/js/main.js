// Spa City Pinball: app controller. Fixed-step loop with interpolation, input timing, cue routing (DMD, audio,
// lamps, effects), screens, saves and the window.__game test hooks.
import { compileTable } from './sim/table.js';
import { spec } from './sim/table-spa-city.js';
import { TICK, BALL_R, autoPlunge, addBall, LAYER, removeBall, SKILL_LANES, flipperDrawAngle, resolveFlipperBall } from './sim/physics.js';
import { createGame, newGame, tick, flipper, plunger, plungerCancel, nudge, gameState, setGameState, mystery, api, launchReady, LADDER, EB_CAP, MODES, nextModeIndex, rampsForLock, BONUS_STEP, modeLeft, DIFFICULTY, heldFrom, DERBY, derbySurging, HEAT, isBoiling, WIZARD, valleyCollectArmed, multiballRescueActive, isOppLive } from './sim/rules.js';
import { makeRng } from './sim/rng.js';
import { createBot } from './sim/bot.js';
import { buildLamps, lampStates } from './sim/lamps.js';
import { FACTS, ATTRACT_FACTS } from './sim/facts.js';
import { DMD, batchDmdCues, paintDMD, makeSilhouettes } from './ui/dmd.js';
import { createInput, applyKeys, customKeys, keyName, KEYS } from './ui/input.js';
import { createScreens } from './ui/screens.js';
import { createCoach, setTipKeys } from './ui/coach.js';
import { audio, unlock, sfx, setVolumes, startMusic, resetMusic, musicIntensity, duckMusic, unduckMusic, ambienceParam, audioList, audioNow, audioRender, cueRender, duckRender, rideRender, rollRender, setRoll, setCharge, chargeRender, pauseAudio, suspendAudio, unsuspendAudio, resumeAudio, slowmoDip } from './ui/audio.js';
import { sceneMix } from './ui/music.js';
import { store, loadSettings, saveSettings, loadScores, hasPersonalScore, qualifies, finishRecord, commitPending, saveLock, loadResume, saveResume, storageWritable, claimResume, newId, loadStats, saveStats, loadDaily, commitFinish, reconcileFinishes, newerSave, refreshNewer, storageFailed, onSaveFailure, isSaveKey, isFinKey, recoverPending, savePending, clearPending } from './save.js';
import { gameTally, addTally, newlyEarned, goalById, rankOf, todayKey, dailySeed, DAILY_OPTS, streakOf, setToday, bestWinsOf } from './progress.js';
import { createView2D, plungerCancelPull } from './gfx/view2d.js';
import { createView3D } from './gfx/view3d.js';
import { probeGL, requiredModels } from './gfx/view3d-meta.js';
import { switchCenters, visualOrigin, ACCENT_RANK, accentRegion, accentDuration, arbitrateAccents, kickerAt, autoPullPose } from './gfx/hardware.js';

const $ = (s) => document.querySelector(s);
const qs = new URLSearchParams(location.search);
const TEST = !!window.__TEST__;
const T = compileTable(spec);
const SW_AT = switchCenters(T);
const KICK_AT = Object.fromEntries(kickerAt(T).map((k) => [k.side, k]));
let lastAccents = [];
const LAMPS = buildLamps();
const fmt = (n) => Number(n).toLocaleString('en-US');
const MAX_DT = 0.1;   // longest real time one frame may simulate (a stall beyond it slows the game instead)

const app = {
  settings: loadSettings(),
  // live pointer-coarseness check (not frozen at boot) so 2-in-1 / hybrid devices update cleanly (W5-S5-04)
  get touch() { return matchMedia('(pointer: coarse)').matches; },
  sfx: (n) => sfx(n),
  scores: (balls = app.scoresBalls(), difficulty = app.scoresDiff()) => loadScores(balls, difficulty),
  // the table the High scores screen opens on: the length the player plays, unless they have only ever saved scores on the other table (an older save keeps its scores on the 3-ball one)
  scoresBalls: () => { const b = app.settings.balls; return b === 5 && store.get('scores5', null) == null && store.get('scores', null) != null ? 3 : b; },
  scoresDiff: () => app.settings.difficulty,
  stats: loadStats(),
  storageOk: () => !storageFailed() && storageWritable(),
  newerSave: () => newerSave(),
  announce: (text, kind = 'urgent') => announce(text, kind),
};

let G = createGame(T, { seed: TEST ? 1 : (Date.now() & 0xffff) }), gameGen = 0;
const serveTag = (kind = 'launch') => ({ serve: kind, gen: gameGen, ball: G.player.ball, serveId: G.ball.serveId });
let beat = [], personalBeat = false;   // the high-score table of the game being played, best first: shows Hot Springs cues until the player sets a personal score, then the next score to pass (S3-13 / W1-S1-13)
function refreshBeat() {
  beat = G.settings.practice ? [] : loadScores(G.player.ballsPerGame, G.difficulty);   // a practice game is not ranked, so it has nothing to beat (W1-P-N05: by balls and difficulty)
  personalBeat = !G.settings.practice && hasPersonalScore(storageFailed() ? app.stats : loadStats());   // W1-S1-13: prefer Hot Springs cues until the player sets a personal score
}
let demo = true, bot = null, paused = false, acc = 0, lastNow = performance.now(), timeScale = 1, slowLeft = 0;
const SLOW_EASE = 0.18;   // final 180 ms ease-out back to 1.0x visual relief (W4-S2-03)
// W6-S5-03: the ready beat. Resume closes the menu and brings the sound back at once, but a ball loose on the table stays where it is for
// READY_SEC ('READY' on the display and the callout) so the hands can get back to the flippers; the first flip, plunge or nudge starts it at once.
const READY_SEC = 0.8, READY_CALLOUT = { text: 'READY', sub: '', prio: 2 };
let readyLeft = 0, lastAlpha = 1, frozenAlpha = null, readyWake = false, readyWait = false, unfrozeAt = 0;
let renderClock = null, playClock = 0, view = null, view2d = null, view3d = null, loading = true, frameNo = 0, lastFact = 0, overTimer = 0, overShow = null, overReadyAt = 0;
const playFrozen = () => paused || readyLeft > 0 || (typeof screens !== 'undefined' && screens.sharing) || (!demo && !!screens.current);
const endReady = () => { if (readyLeft > 0) { readyLeft = 0; readyWait = false; readyWake = true; unfrozeAt = lastNow = performance.now(); } };
function resetVisualState() {
  timeScale = 1; slowLeft = 0; acc = 0; readyLeft = 0; frozenAlpha = null; readyWake = false; readyWait = false;
  effects.length = 0; lastAccents = []; prev.clear(); returningStroke = null; activeAutoPull = null;
  clearPlungeOwner();
  hapticAt = 0; hapticPrio = 0;
  dmdPruned = false;
  hideCalloutNow();
  uiCache.openLane = -1;
  scoreEl.classList.remove('score-pop');
  lastNow = performance.now(); restView = null;
  if (view3d && view3d.resetVisual) view3d.resetVisual();
  if (view2d && view2d.resetVisual) view2d.resetVisual();
}
const cancelOver = () => { clearTimeout(overTimer); overTimer = 0; overShow = null; overReadyAt = 0; };
// W6-S6-04 / S6-05: leaving a finished game in the app (the title, or a new game) before its initials are entered abandons the entry
let overEntry = null, pendingClear = null;
const abandonOver = () => {
  const p = overEntry;
  if (p) {
    const prev = pendingClear;
    const task = saveLock('pending', () => clearPending(p), pendingUnavailable);
    const done = (prev ? Promise.allSettled([prev, task]) : task).finally(() => {
      if (pendingClear === done) pendingClear = null;
    });
    pendingClear = done;
  }
  overEntry = null;
  cancelOver();
};
// The attract demo is a live game: it rests (no sim, no redraw, the last picture stays up) while the player reads a menu, under
// reduced motion, and once nobody has touched the page for DEMO_REST_MS. Any key, tap or pointer movement wakes it. (S6-09)
const DEMO_REST_MS = 30000;
let lastActive = performance.now(), restView = null, drawn = 0;   // drawn counts the frames the view was drawn, for tests
for (const ev of ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel']) window.addEventListener(ev, () => { lastActive = performance.now(); }, { passive: true });
const demoResting = (ts) => demo && (reducedMotion() || (!!screens.current && screens.current !== 'title') || ts - lastActive > (window.__game.demoRestMs ?? (TEST ? Infinity : DEMO_REST_MS)));
const prev = new Map();
let returningStroke = null, activeAutoPull = null, drawnSeat = null, launchPtr = null, plungeOwner = null;
const clearPlungeOwner = () => { plungeOwner = null; launchPtr = null; };
let lastDots = null, lastDmdW = 0;
const uiCache = {};
const touchChip = () => matchMedia('(max-aspect-ratio: 4 / 5)').matches;   // the phone-portrait score plate
const shortWide = () => matchMedia('(max-height: 300px) and (min-aspect-ratio: 2 / 1)').matches;   // W2-P-N01: short wide player frame (e.g. 863x256) fits #modeline on one line
const setText = (sel, v) => { if (uiCache[sel] === v) return false; uiCache[sel] = v; $(sel).textContent = v; return true; };
// The phone-portrait score and status line (and short wide landscape #modeline) are never cut off (W5-S3-01, W2-P-N01): a line too long for its place is set smaller, measured when its text or the layout changes.
const FIT = ['#score', '#modeline'];
// W6-S2-06: a line given a shorter wording (the status pill's 'Mt. Tower') takes it rather than going under LINE_MIN_PX, on the narrowest phones only.
const LINE_MIN_PX = 11, lineShort = {};
function shrinkLine(el) { for (let k = 0; k < 6 && el.scrollWidth > el.clientWidth; k++) el.style.fontSize = (parseFloat(getComputedStyle(el).fontSize) * Math.min(0.97, el.clientWidth / el.scrollWidth)).toFixed(2) + 'px'; }
function fitLine(sel) {
  const el = $(sel);
  el.style.fontSize = '';
  if (lineShort[sel] != null && el.textContent !== uiCache[sel]) el.textContent = uiCache[sel];
  if (!touchChip() && !(sel === '#modeline' && shortWide())) return;
  shrinkLine(el);
  if (lineShort[sel] && parseFloat(el.style.fontSize) < LINE_MIN_PX) { el.textContent = lineShort[sel]; el.style.fontSize = ''; shrinkLine(el); }
}
const setLine = (sel, v, short = null) => { const changed = setText(sel, v); if (changed || short !== (lineShort[sel] ?? null)) { lineShort[sel] = short; fitLine(sel); } };
const dmd = new DMD();
const effects = [];   // flashes, steam, shake → the view

// ------------------------------------------------------------------------------------------------- views
const canvasGL = $('#gl'), canvas2D = $('#c2d'), tableEl = $('#table'), calloutEl = $('#callout'), scoreEl = $('#score');
const BIG_SCORE_JUMP = 25000;
let lastScore = 0;
scoreEl.addEventListener('animationend', (e) => { if (e.animationName === 'score-pop') scoreEl.classList.remove('score-pop'); });
const CALLOUT_EXIT = 0.12;
let calloutExitLeft = 0, dmdPruned = false;
function hideCalloutNow() {
  calloutExitLeft = 0;
  uiCache.callout = false; uiCache.coKey = ''; uiCache.coClimax = false;
  calloutEl.classList.remove('exiting', 'climax');
  calloutEl.hidden = true;
  setText('#co-t', ''); setText('#co-s', ''); setText('#co-m', '');
}
function calloutExitFrame(dt = 0) {
  if (!(calloutExitLeft > 0)) return;
  if (paused || demo || G.scene !== 'game' || !app.settings.callouts || !coachEl.hidden || reducedMotion()) { hideCalloutNow(); return; }
  if (!document.hidden && dt > 0) {
    calloutExitLeft -= dt;
    if (calloutExitLeft <= 0) hideCalloutNow();
  }
}
function reducedMotion() { return app.settings.motion === 'reduced' || (app.settings.motion === 'auto' && matchMedia('(prefers-reduced-motion: reduce)').matches); }
// the page's own animations follow the setting, and the system setting when that changes mid-visit. `motion-full`: the player chose Full, so the stylesheet's @media guard stands aside (W5-S4-01)
function motionClasses() {
  const reduced = reducedMotion();
  if (reduced) {
    // Consume live triggers even if the 3D table is hidden or the clock is paused.
    for (const e of effects) e.still = true;
    activeAutoPull = null;
    if (view3d) view3d.clearSparks();
  }
  document.body.classList.toggle('reduced', reduced);
  document.body.classList.toggle('motion-full', app.settings.motion === 'full');
  if (screens.current === 'settings') screens.syncMotion();
}
app.reducedMotion = reducedMotion;
const motionWatch = matchMedia('(prefers-reduced-motion: reduce)');   // only listened to: Chromium drops the change event of a list whose `matches` was read since the change
motionWatch.addEventListener('change', motionClasses);

const load3d = { attempts: {}, parsed: 0, placed: 0, fail: null };
function loadScript(src) {
  const k = src.split('/').pop();
  load3d.attempts[k] = (load3d.attempts[k] || 0) + 1;
  return new Promise((res) => { const s = document.createElement('script'); s.src = src; s.onload = () => res(true); s.onerror = () => res(false); document.head.appendChild(s); });
}

// The first view is the flat 2D table: it needs no asset pack, so the title is up at once. The 3D table is built behind it
// (packs and three.js download in parallel, the build yields to the page between steps) and swapped in when it is ready.
const BOOT_PACKS = 4;   // asset pack scripts (art.js, art3d.js, models.js) plus three.js, counted for the progress line
let boot3d = 0, bootPct = 0;
const loadedPacks = new Set();
function bootProgress() {
  const total = Math.max(BOOT_PACKS, (typeof PB_ASSETS !== 'undefined' ? PB_ASSETS.length : 0) + 1);
  bootPct = Math.max(bootPct, Math.round((0.5 * Math.min(1, loadedPacks.size / total) + 0.5 * boot3d) * 100));
  $('#boot-strip').style.setProperty('--p', bootPct + '%');
}
const PACKS_3D = ['art3d.js', 'models.js'];   // the flat table never reads them: a page on it does not download them until the player picks a 3D tier (W3-S5-03, W3-S4-02)
let packsP = null, threeP = null, upgrading = false, retry3dWant = false, modeArtReady = false;
const pack3dP = new Map();
function drop3dPack(f) {
  if (f === 'models.js') { pack3dP.delete(f); loadedPacks.delete(f); window.__PB_MODELS = null; }
  else if (f === 'art') {
    const d = PACKS_3D.filter((p) => p !== 'models.js');
    if (d.length) { d.forEach((p) => { pack3dP.delete(p); loadedPacks.delete(p); }); if ('__PB_ART3D' in window) window.__PB_ART3D = null; }
    else { packsP = null; loadedPacks.delete('art.js'); }
  } else { pack3dP.delete(f); loadedPacks.delete(f); if (f === 'art3d.js' && '__PB_ART3D' in window) window.__PB_ART3D = null; }
}
function startLoads() {
  const want = qs.get('tier') || app.settings.tier;
  const one = (k, p) => p.then((ok) => { if (ok) loadedPacks.add(k); else loadedPacks.delete(k); bootProgress(); return ok; });
  const packs = typeof PB_ASSETS !== 'undefined' ? PB_ASSETS : [];
  if (!packsP) {
    packsP = Promise.all(packs.filter((f) => !PACKS_3D.includes(f)).map((f) => one(f, loadScript('assets/' + f).then((ok) => { if (ok && f === 'art.js' && window.__PB_ART && window.__PB_ART.backglass) { $('.glass-art').style.backgroundImage = `url(${window.__PB_ART.backglass})`; document.documentElement.style.setProperty('--backglass', `url(${window.__PB_ART.backglass})`); } return ok; })))).then((oks) => { const ok = oks.every(Boolean); if (!ok) packsP = null; return ok; });
  }
  const lazy = packs.filter((f) => PACKS_3D.includes(f));
  let lazyP = Promise.resolve({}), tP = Promise.resolve(false);
  if (want !== '2d') {   // a download that failed is tried again the next time a 3D tier is picked (W3-P-N02, W3-S4-02)
    for (const f of lazy) if (!pack3dP.has(f)) pack3dP.set(f, one(f, loadScript('assets/' + f)).then((ok) => { if (!ok) drop3dPack(f); return ok; }));
    lazyP = Promise.all(lazy.map((f) => pack3dP.get(f).then((ok) => [f, ok]))).then(Object.fromEntries);
    if (!threeP) threeP = window.THREE ? (loadedPacks.add('three'), bootProgress(), Promise.resolve(true)) : one('three', loadScript('vendor/three-r186.min.js')).then((ok) => { const has = ok && !!window.THREE; if (!has) { threeP = null; loadedPacks.delete('three'); } return has; });
    tP = threeP;
  }
  return Promise.all([packsP, lazyP, tP]).then(([eagerOk, packs3d, threeOk]) => ({ eagerOk: !!eagerOk, packs3d, threeOk: !!threeOk, lazy }));
}

function initView2D() {
  view2d = createView2D(canvas2D, T, LAMPS);
  view = view2d;
  document.body.dataset.view = '2d';
  resize();
}

// W3-S4-08 (CD-WF3-10): dedicated handoff guard; only demo, pause, non-play, or a genuinely settled shooter rest.
function canHandoff3D() {
  if (demo || paused || G.scene !== 'game') return true;
  if (readyLeft > 0 || G.mb || activeAutoPull || returningStroke) return false;
  const pl = G.w.plunger;
  if (pl.holding || pl.pull > 0 || pl.vel > 0 || plungeOwner !== null || launchPtr !== null) return false;
  if (!G.w.balls.length) return true;
  if (G.player.tilted || G.ball.fed || !G.ball.inLane || G.ball.plungeCommitted != null || G.w.balls.length !== 1) return false;
  const b = G.w.balls[0];
  if (b.held || b.layer !== LAYER.FIELD || (G.ball.serveId != null && b.id !== G.ball.serveId) || b.x < pl.x0 || b.x > pl.x1) return false;
  const restY = pl.y + BALL_R;
  if (Math.abs(b.y - restY) <= 0.05 && Math.abs(b.vx) <= 1 && Math.abs(b.vy) <= 1 && b.still >= 0.08) return true;
  // Untouched fresh serve frozen by a test pause before its 0.5 mm spawn drop ticks to rest.
  return !!(TEST && window.__game.paused && G.w.tick < 15 && G.player.warnings === 0 && G.ball.switches === 0 && !G.ball.launched &&
    b.vx === 0 && b.vy <= 1 && b.vy >= -35 && b.y >= restY - 0.05 && b.y <= 104.01);
}
const HANDOFF_WAIT_MS = 30000, HANDOFF_POLL_MS = 100;
const handoff = { gen: 0, phase: 'idle', upgrades: 0, timeouts: 0, reschedules: 0, cancels: 0, disposals: 0, candidateDisposals: 0, lastReason: null, transitions: [] };
let activeHandoff = null, pending3d = null, handoffWake = null;
const wantFlat = () => !qs.get('tier') && app.settings.tier === '2d';
const recordHandoff = (phase, kind, extra) => {
  handoff.transitions.push({ phase, kind, t: Math.round(performance.now()), view: view ? view.kind : null, ...(extra || {}) });
  if (handoff.transitions.length > 80) handoff.transitions.shift();
};
function wakeHandoff() { const fn = handoffWake; if (fn) { handoffWake = null; fn(); } }
function pokeHandoff() { if (handoffWake && canHandoff3D()) wakeHandoff(); }
function sleepHandoff(token, ms) {
  if (token.cancelled()) return Promise.resolve();
  return new Promise((res) => {
    let done = false;
    const prev = handoffWake;
    const finish = () => { if (done) return; done = true; clearTimeout(tid); if (handoffWake === finish) handoffWake = null; res(); };
    if (prev) prev();
    const tid = setTimeout(finish, ms);
    handoffWake = finish;
  });
}
function disposeCandidate(entry, reason) {
  if (!entry || entry.disposed) return false;
  entry.disposed = true;
  if (pending3d === entry) pending3d = null;
  entry.v3.dispose();
  handoff.disposals++; handoff.candidateDisposals++; handoff.lastReason = reason;
  recordHandoff(handoff.phase, 'disposed', { reason });
  return true;
}
function cancelHandoff(reason) {
  if (activeHandoff) activeHandoff.token.cancel(reason);
  if (pending3d && !pending3d.warming) disposeCandidate(pending3d, reason);
}
async function waitQuiet(token, phase) {
  const sliceMs = () => Math.max(10, Number(window.__game && window.__game.handoffWaitMs) || HANDOFF_WAIT_MS);
  let t0 = performance.now();
  while (!canHandoff3D()) {
    if (token.cancelled()) return false;
    if (wantFlat()) { token.cancel('flat'); return false; }
    if (activeHandoff && activeHandoff.token === token) activeHandoff.deferred = true;
    const nowMs = performance.now(), slice = sliceMs();
    if (nowMs - t0 >= slice) {
      handoff.timeouts++; handoff.reschedules++; recordHandoff(phase, 'timeout-reschedule');
      t0 = nowMs;
      await sleepHandoff(token, 0);
      if (token.cancelled()) return false;
      continue;
    }
    await sleepHandoff(token, Math.min(HANDOFF_POLL_MS, Math.max(10, Math.floor(slice / 4))));
    if (token.cancelled()) return false;
  }
  return !token.cancelled() && canHandoff3D();
}
async function upgradeTo3D() {
  const want = qs.get('tier') || app.settings.tier;
  if (want === '2d') return;
  if (gl.lost) { gl.back = true; return; }   // it is built when the context comes back
  if (view3d) { show3D(); return; }
  gl.back = false; retry3dWant = false;   // W6-S6-02: this build pays any rebuild owed; a loss while it runs owes one again (the lost handler, buildAndSwap's catch and bail-out)
  upgrading = true; boot3d = 0; bootPct = 0; $('#boot-strip').hidden = false; bootProgress();
  let again = null;
  try { await buildAndSwap(want, startLoads()); } finally {
    upgrading = false; $('#boot-strip').hidden = true;
    // W6-S6-02: a restore that came while this was building was turned away (backTo3D waits for `upgrading`): a rebuild owed with the context back starts now
    if (gl.back && view !== view3d) again = backTo3D();
    else if (retry3dWant && !view3d && view === view2d && (qs.get('tier') || app.settings.tier) !== '2d') { retry3dWant = false; again = upgradeTo3D(); }
    else retry3dWant = false;
  }
  if (again) await again;
}
// The 3D table is built once (one renderer on its canvas) and kept while the flat one shows; a change of Quality back to a 3D tier takes it again (W3-P-N01).
function show3D() {
  view = view3d;
  if (!view3d.setTier(app.settings.tier)) resize();   // a change of tier sizes it; if there is none, the table may have been resized behind the flat one
  render(frozenAlpha != null ? frozenAlpha : Math.min(1, acc / TICK));   // drawn once before it is shown, at its own size
  document.body.dataset.view = '3d';
}
// The system can take the WebGL context away (a phone short of memory, a driver restart). The flat table takes over at once and the game goes on. When the
// context comes back the 3D table is built again behind it, if it was the one showing; a page that keeps losing it stays flat until the player picks a tier.
// W6-S6-02: `back` is a rebuild owed, kept until a build starts: the system's lost event can come after a build already failed on the lost context
// (three.js reads a null shader precision), and must not then clear it. `ctx` is the canvas's context once a 3D table was built on it.
const gl = { lost: false, losses: 0, back: false, most: 3, ctx: null, met: 0 };   // met: builds that found the context lost (W6-S6-02 follow-up; tests read it)
const ctxLost = () => { try { return !!gl.ctx && gl.ctx.isContextLost(); } catch { return false; } };
const backTo3D = () => (gl.back && !gl.lost && !ctxLost() && gl.losses <= gl.most && !upgrading ? upgradeTo3D() : null);
canvasGL.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();   // without this the browser never gives it back
  gl.lost = true; gl.losses++; gl.back = gl.back || upgrading || !!pending3d || (!!view3d && view === view3d);
  cancelHandoff('contextlost');
  if (!view3d) return;
  if (view === view3d) { view3d.hide(); view = view2d; document.body.dataset.view = '2d'; }
  view3d.dispose(); view3d = null;
  handoff.disposals++;
});
canvasGL.addEventListener('webglcontextrestored', () => { gl.lost = false; backTo3D(); });
function attachView3D(v3, placedN) {
  load3d.parsed = load3d.placed = placedN; load3d.fail = null;
  view3d = v3;
  if (!gl.ctx) try { gl.ctx = canvasGL.getContext('webgl2'); } catch { /* none to watch */ }   // the context three.js made on this canvas (not a new one)
  // the governor stepped a tier: with Automatic quality, remember where it landed so the next visit starts there
  // W6-S6-01: and when the step gave a tier up (it fell from it a second time), Automatic climbs no higher than where it landed on later visits
  // (`tierCap`), until the player picks Automatic again
  v3.onTier = (name, gaveUp) => {
    const cap = gaveUp ? name : app.settings.tierCap;
    if (app.settings.tier === 'auto' && (app.settings.tierLearned !== name || (cap || '') !== (app.settings.tierCap || ''))) {
      const base = storageFailed() ? { ...app.settings } : loadSettings();
      if (base.tier === 'auto') {
        base.tierLearned = name;
        if (cap) base.tierCap = cap;
        app.settings = { ...app.settings, tierLearned: name, ...(cap ? { tierCap: cap } : {}) };
        saveSettings(base);
      }
    }
  };
  v3.quiet = canHandoff3D;   // the painting is done again at another tier's sharpness at a real lull, not mid-rally or mid-stroke
  v3.canStepUp = () => app.settings.tier === 'auto';   // a tier the player picked is theirs: the governor does not raise it
  v3.onTooSlow = () => { if (app.settings.tier === 'auto') { v3.hide(); view = view2d; document.body.dataset.view = '2d'; } };
}
async function buildAndSwap(want, loads) {
  const gen = ++handoff.gen, losses = gl.losses;
  const lost = () => gl.losses !== losses || ctxLost();
  const markLost = () => { if (!lost()) return false; gl.back = true; gl.met++; return true; };
  const drop = (r) => { markLost(); disposeCandidate(entry, r || token.reason || 'contextlost'); };
  const token = {
    gen, losses, aborted: false, reason: null,
    cancel(reason) {
      if (this.aborted) return;
      this.aborted = true; this.reason = reason;
      handoff.cancels++; handoff.lastReason = reason;
      recordHandoff(handoff.phase, 'cancelled', { reason });
      wakeHandoff();
    },
    cancelled() {
      if (!this.aborted && lost()) this.cancel('contextlost');
      return this.aborted || gen !== handoff.gen;
    },
  };
  const run = { token, deferred: false };
  activeHandoff = run;
  handoff.phase = 'loads';
  recordHandoff('loads', 'start', { gen, want });
  let entry = null;
  try {
    const res = await loads;
    if (gl.lost || lost()) { gl.back = true; if (lost()) gl.met++; return; }
    if (token.cancelled()) return;
    const bad = res.lazy.filter((f) => !res.packs3d[f]);
    if (!res.threeOk || !res.eagerOk || bad.length || PACKS_3D.some((f) => !res.lazy.includes(f))) {
      bad.forEach(drop3dPack); if (!res.threeOk) { threeP = null; loadedPacks.delete('three'); } if (!res.eagerOk) { packsP = null; loadedPacks.delete('art.js'); }
      load3d.parsed = load3d.placed = 0; load3d.fail = 'pack:' + bad.join(',');
      return;
    }
    if (!probeGL() || markLost()) return;
    let v3 = null;
    handoff.phase = 'build';
    try { v3 = await createView3D(canvasGL, T, LAMPS, { tier: want, learned: () => app.settings.tierLearned, cap: () => app.settings.tierCap, reducedMotion, gate: () => waitQuiet(token, 'build'), shouldAbort: () => token.cancelled(), onArtDecoded: () => { modeArtReady = true; }, progress: (p) => { boot3d = p; bootProgress(); } }); } catch (e) {
      if (markLost()) return;
      if (e && e.failedPacks) e.failedPacks.forEach(drop3dPack);
      load3d.parsed = e && e.counts ? e.counts.parsed : 0; load3d.placed = e && e.counts ? e.counts.placed : 0; load3d.fail = e && e.message ? e.message : String(e);
      console.error('3D view failed, using 2D', e); return;
    } finally {
      if (!window.__PB_MODELS) pack3dP.delete('models.js');
      if (!window.__PB_ART3D && !modeArtReady) { pack3dP.delete('art3d.js'); loadedPacks.delete('art3d.js'); }
    }
    if (!v3) { markLost(); return; }
    if (!gl.ctx) try { gl.ctx = canvasGL.getContext('webgl2'); } catch { /* none to watch */ }
    entry = { v3, token, warming: true, disposed: false };
    pending3d = entry;
    const placedN = v3.info && v3.info().toys ? v3.info().toys.models : 0;
    if (placedN < requiredModels(T).length) { disposeCandidate(entry, 'incomplete'); drop3dPack('models.js'); load3d.parsed = load3d.placed = placedN; load3d.fail = 'incomplete'; console.error('3D view failed, using 2D', new Error('incomplete')); return; }
    const size = () => { const r = tableEl.getBoundingClientRect(); return [r.width, r.height, Math.min(window.devicePixelRatio || 1, v3.maxRatio())]; }, at = size();
    v3.resize(...at);
    handoff.phase = 'warm';
    const warmed = await v3.warm();
    entry.warming = false;
    if (!warmed || token.cancelled() || lost()) { drop(); return; }
    if (TEST && typeof window.__game.handoffHold === 'function') {
      handoff.phase = 'hold'; recordHandoff('hold', 'enter');
      await window.__game.handoffHold();
      recordHandoff('hold', 'release');
    }
    for (;;) {
      if (token.cancelled() || lost()) { drop(); return; }
      if (wantFlat()) {
        if (run.deferred || !canHandoff3D()) { token.cancel('flat'); disposeCandidate(entry, 'flat'); return; }
        // W3-P-N01: flat chosen on a quiet screen keeps the built 3D table hidden for instant switch-back
        pending3d = null; attachView3D(v3, placedN); v3.hide();
        handoff.phase = 'hidden'; recordHandoff('commit', 'kept-hidden-2d');
        return;
      }
      if (!canHandoff3D()) {
        if (!run.deferred) { run.deferred = true; recordHandoff('commit', 'deferred'); }
        handoff.phase = 'wait';
        if (!(await waitQuiet(token, 'commit'))) { drop(token.reason || 'cancelled'); return; }
        continue;
      }
      // W3-S4-08 (CD-WF3-10): final synchronous recheck immediately before showing the 3D view
      if (token.cancelled() || lost() || wantFlat() || !canHandoff3D()) continue;
      break;
    }
    pending3d = null;
    attachView3D(v3, placedN);
    view = v3;
    const retiered = app.settings.tier !== 'auto' && !qs.get('tier') && v3.setTier(app.settings.tier);
    if (!retiered && size().some((q, i) => q !== at[i])) resize();
    render(frozenAlpha != null ? frozenAlpha : Math.min(1, acc / TICK));
    document.body.dataset.view = '3d';
    handoff.upgrades++;
    handoff.phase = '3d';
    recordHandoff('commit', 'swapped', { tier: v3.tier });
  } finally {
    if (!window.__PB_MODELS) loadedPacks.delete('models.js');
    if (entry && !entry.disposed && view3d !== entry.v3) disposeCandidate(entry, token.reason || 'abandoned');
    if (pending3d === entry) pending3d = null;
    if (activeHandoff === run) activeHandoff = null;
    if (handoff.phase !== '3d' && handoff.phase !== 'hidden') handoff.phase = 'idle';
  }
}

let drawnWidth, drawnHeight;
function resize() {
  if (!view2d) return;
  restView = null;   // a resizing canvas is blank until it is drawn: a resting demo draws again
  const r = tableEl.getBoundingClientRect();
  drawnWidth = r.width; drawnHeight = r.height;
  const ratio = Math.min(window.devicePixelRatio || 1, view && view.kind === '3d' ? view.maxRatio() : 2);
  if (view && view.kind === '3d') view.resize(r.width, r.height, ratio);
  view2d.resize(r.width, r.height, Math.min(window.devicePixelRatio || 1, 2));
  sizeDMD();
  dockCoach(); dockToast(); dockRowStrip(); dockCallout();
  FIT.forEach(fitLine);
}
window.addEventListener('resize', resize);
// Browser chrome or an inset may finish changing after the window event.
// Recheck on the next frame, without keeping a page-wide observer alive.
window.addEventListener('resize', () => requestAnimationFrame(() => {
  const r = tableEl.getBoundingClientRect();
  if (r.width && r.height && (r.width !== drawnWidth || r.height !== drawnHeight)) resize();
}));

// Mirror the meter outside the contact patch. Both scales use the same physical
// bands, selected lane and sub-percent pull, including the cancellation glide.
const gauge = document.createElement('div');
gauge.id = 'gauge';
gauge.setAttribute('aria-hidden', 'true');
gauge.innerHTML = '<span class="skill"></span><span class="power"></span>';
$('#side').insertBefore(gauge, $('.buttons'));
// the marks of the three top lanes (S, P, A) along the Launch bar, where the pull puts the ball in each (S1-04)
const skillMarks = [...document.querySelectorAll('#skill i')];
skillMarks.forEach((m, i) => { m.style.left = SKILL_LANES[i][0] * 100 + '%'; m.style.width = (SKILL_LANES[i][1] - SKILL_LANES[i][0]) * 100 + '%'; });

const gaugeMarks = skillMarks.map(m => gauge.firstChild.appendChild(m.cloneNode(true)));

const dmdCanvas = $('#dmd'), dmdCtx = dmdCanvas.getContext('2d');
function sizeDMD() {
  const r = dmdCanvas.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2);
  dmdCanvas.width = Math.max(128, Math.round(r.width * d)); dmdCanvas.height = Math.max(32, Math.round(r.height * d));
  lastDots = null;   // sizing a canvas clears it: paint the dots again even if none of them changes (a still display would stay blank)
}

// ------------------------------------------------------------------------------------------------- game control
// W6-S6-03 (CD-WF6-11): with ?debug=physics the corner also shows the frame rate and the quality tier, so the owner's check on a real phone
// gives a real GPU number. A player never sees it.
function debugReadout() {
  const el = document.createElement('div');
  el.id = 'debug-fps';
  el.style.cssText = 'position:fixed;left:4px;bottom:4px;z-index:99;padding:2px 6px;font:12px/1.4 monospace;color:#fff;background:#000c;pointer-events:none';
  document.body.append(el);
  let n = 0, t0 = performance.now();
  const count = (t) => {
    n++;
    if (t - t0 >= 1000) { el.textContent = `${Math.round((n * 1000) / (t - t0))} fps · ${!view ? '-' : view.kind === '3d' ? view.tier : view.kind}`; n = 0; t0 = t; }
    requestAnimationFrame(count);
  };
  requestAnimationFrame(count);
}

function startDemo() {
  disarmBackGuard();   // the title (quit, or the attract mode) has no game for Back to lose
  resetVisualState();
  lastScore = 0;
  demo = true;
  abandonOver();   // a finished game's entry or game-over card must not open over the title
  G = createGame(T, { seed: TEST ? 3 : (Date.now() & 0xffff) }); gameGen++;
  newGame(G, { balls: 3, practice: true });
  bot = createBot(G, { skill: 0.9, seed: 11 });
  G.cues.length = 0; pruneLive();
  document.body.dataset.scene = 'title';
  applyAudioMix('title'); startMusic('title');
  pokeHandoff();
}

// copy back only the saved values that have the same shape as a fresh game's (storage anyone can edit)
function mergeKnown(dst, src) {
  for (const k of Object.keys(dst)) {
    const a = dst[k], b = src[k];
    if (Array.isArray(a)) { if (Array.isArray(b) && b.length === a.length && b.every((x) => typeof x === typeof a[0] && (typeof x !== 'number' || Number.isFinite(x)))) dst[k] = b.slice(); }
    else if (a !== null && typeof b === typeof a && (typeof b !== 'number' || Number.isFinite(b))) dst[k] = b;
  }
}

// Each start, including a continuation, owns only its own serves. Losing
// a checkpoint to a claim in another tab also retires this writer.
let boundary = null, boundaryPending = null;
function trackPending(task) {
  const prev = boundaryPending;
  const done = (prev ? Promise.allSettled([prev, task]) : task).finally(() => {
    if (boundaryPending === done) boundaryPending = null;
  });
  boundaryPending = done;
  return task;
}
function changeBoundary(act) {
  trackPending(saveLock('resume', act, () => showSaveNotice('Could not update the saved game on this device.')));
}
function releaseBoundary() {
  if (!boundary) return;
  const owner = boundary;
  boundary = null;
  changeBoundary(() => {
    const r = loadResume();
    if (r && r.owner === owner.id) claimResume(r);
  });
}
function saveBoundary() {
  if (!boundary || (G.player.ball === 1 && !G.player.score)) return;
  const owner = boundary;
  // Freeze at the serve. Play can advance while a second tab holds the lock.
  const boilLeft = G.f.boilUntil > G.t ? Math.max(0, Math.min(HEAT.boilSecs, G.f.boilUntil - G.t)) : 0;
  const args = JSON.parse(JSON.stringify([G.player, G.f, G.settings.practice, G.difficulty, G.daily, G.rng.state(), G.ball.skillLane, owner.id, boilLeft]));
  changeBoundary(() => {
    const r = loadResume();
    if (r ? r.owner !== owner.id : owner.written) {
      if (owner === boundary) boundary = null;
      return;
    }
    if (saveResume(...args)) {
      owner.written = true;
      // Returning to Title while the lock was busy can predate the write.
      // The browser sends storage events only to the other documents.
      if (boundary === owner && screens.current === 'title') screens.title();
    }
  });
}
app.canContinue = () => !!boundary && loadResume()?.owner === boundary.id;
app.resumeInfo = () => loadResume();
app.runInfo = () => ({ ball: G.player.ball, balls: G.player.ballsPerGame, daily: !!G.daily, dailyKey: G.daily || null, practice: !!G.settings.practice, difficulty: G.difficulty, score: G.player.score });
app.isDaily = () => !!G.daily;
app.start = (resume = null, o = {}) => {
  unlock(); resumeAudio();
  if (!resume) releaseBoundary();
  boundary = { id: newId(), written: false };
  clearLive(true);   // W5-S5-05 / W5-S4-04: flush any stale screen-reader backlog and expired active text before a new/resumed game starts
  resetVisualState();
  demo = false; bot = null; paused = false;
  const today = todayKey();
  const daily = resume ? (resume.daily === today ? resume.daily : null) : o.daily ? today : null;   // the daily table: dealt from the date, fixed rules (W6-P-N03: demote stale daily resume)
  G = createGame(T, { seed: daily ? dailySeed(daily) : TEST ? 1 : (Date.now() & 0xffffff) }); gameGen++;
  G.daily = daily; G.earnedNow = [];
  const fixed = daily && !resume ? DAILY_OPTS : null;
  // the ladder starts at a different mode each game (CL-02): by the count of games started, or by the date on a daily table; a resumed game has its own
  let first = null;
  if (!resume) {
    if (daily) first = dailySeed(daily) % 6;
    else if (!TEST || window.__game.ladder) {
      const st = storageFailed() ? app.stats : loadStats();
      first = st.started % 6;
      st.started++;
      app.stats = st;
      saveStats(st);
    }
  }
  newGame(G, { firstMode: first, balls: fixed ? fixed.balls : resume ? resume.player.ballsPerGame : app.settings.balls, practice: fixed ? fixed.practice : resume ? resume.practice : app.settings.practice, difficulty: fixed ? fixed.difficulty : resume ? resume.difficulty : app.settings.difficulty });
  if (resume) {
    mergeKnown(G.player, resume.player); mergeKnown(G.f, resume.features);
    G.f.locks = Math.max(0, Math.min(2, Math.floor(G.f.locks || 0)));
    G.f.locksLit = Math.max(0, Math.min(3 - G.f.locks, Math.floor(G.f.locksLit || 0)));
    G.f.ebsLit = Math.max(0, Math.min(Math.max(0, EB_CAP - G.player.eb), Math.floor(G.f.ebsLit || 0)));
    // W1-S2-09 (CD-WF1-13): rebase recorded remaining Boil duration once on Continue; cool legacy hot saves with no trustworthy timer to 120 F
    if (resume.boilLeft != null && resume.boilLeft > 0 && G.f.springTemp >= 143) {
      G.f.boilUntil = G.t + resume.boilLeft;
      G.f.springTemp = 143;
    } else {
      G.f.boilUntil = 0;
      if (G.f.springTemp >= 143) G.f.springTemp = 120;
    }
    G.f.grandSoakMult = G.f.grandSoakMult >= 1.5 ? 1.5 : 1;   // W1-S4-01: clamp upgraded Grand Soak multiplier (legacy saves default to 1)
    G.f.held = heldFrom(resume.features.held);   // W1-S2-06: a mode held over at the drain comes back with the game (an older save has none)
    G.f.modeCarry = G.f.modeCarry.map((v) => Math.max(0, Math.min(50, Math.floor(v))));   // W1-S4-07: clamp carried mode progress from storage
    // W1-P-N04: restore PRNG state + skillLane (or mix ball index for legacy resumes) so resumed balls never repeat Ball 1 RNG
    if (resume.rng != null) {
      G.rng = makeRng(resume.rng);
      G.ball.skillLane = resume.skillLane != null ? resume.skillLane : G.rng.int(3);
    } else {
      G.rng = makeRng(((G.seedValue >>> 0) ^ Math.imul(G.player.ball, 0x9e3779b1)) >>> 0);
      G.ball.skillLane = G.rng.int(3);
    }
    // CD-WF6-02: suppress saveResume() on the initial resumed serve cue so routeCues() does not re-write storage 16 ms later
    for (const c of G.cues) if (c.k === 'serve') c.resumed = true;
    G.cues = G.cues.filter((c) => c.k !== 'dmd');
    G.cues.push({ t: G.t, k: 'dmd', text: 'BALL ' + G.player.ball, sub: fmt(G.player.score), ms: 1600, prio: 2, anim: null });
  }
  refreshBeat();
  lastScore = G.player.score;
  coach.disarm();
  coachLastBath = 0; coachLastLocks = 0; coachLastSpa = false; coachLastMode = false; coachOutlaneSeen = false;
  dmd.queue.length = 0; dmd.cur = null;   // a new game starts with a clean display
  dropToasts();
  screens.close();
  document.body.dataset.scene = 'game';
  if (!resume) resetMusic();   // W4-S5-04: clear audiokit's session motif cache on fresh games
  applyAudioMix('main'); startMusic('main', null, true);   // W4-S5-01: set destination mix before opening bar (no wait for title's bar)
  abandonOver();
  tableEl.focus({ preventScroll: true });
};
app.chooseGame = (expected, choice) => {
  if (!expected && !loadResume()) { app.start(null, { daily: choice === 'daily' }); return; }
  unlock();
  saveLock('resume', () => {
    if (screens.current !== 'title') return;
    const r = loadResume();
    if (!r || JSON.stringify(r) !== JSON.stringify(expected)) {
      screens.title();
      showSaveNotice('The saved game changed. Choose again.');
      return;
    }
    const consumed = claimResume(expected);
    if (!consumed && choice === 'continue') {
      saveNoticeDismissed = false;
      showSaveNotice('Could not open this saved game. Retry Continue or start a new game.');
      return;
    }
    boundary = null;
    app.start(choice === 'continue' ? expected : null, { daily: choice === 'daily' });
  }, () => {
    if (screens.current !== 'title') return;
    saveNoticeDismissed = false;
    if (choice === 'continue') showSaveNotice('Could not open this saved game. Retry Continue or start a new game.');
    else {
      app.start(null, { daily: choice === 'daily' });
      showSaveNotice('The previous save remains. This game cannot replace it.');
    }
  });
};
app.restart = () => app.start(null, { daily: !!G.daily });
app.startDaily = () => app.start(null, { daily: true });
// W6-S2-02: merge the live ranked game's tally into the displayed stats when Records or progress() reads mid-game,
// without mutating app.stats (so recordGame() never double-counts and quitting abandons uncommitted points cleanly).
function liveStats() {
  const st = app.stats;
  if (demo || !G || G.scene === 'over' || G.settings.practice) return st;
  const merged = addTally(st, gameTally(G));
  const diff = G.difficulty || 'standard';
  const best = { ...st.best, [diff]: Math.max(st.best[diff] || 0, G.player.score) };
  return { ...st, ...merged, best, bestWins: Math.max(st.bestWins || 0, bestWinsOf(G.f)) };
}
// W5-S1-05: sanitize a saved resume snapshot into a tally without mutating storage, so Records opened from Title
// while a ranked Continue exists never contradicts mid-game earned Goals with 0 lifetime counts.
function resumeTally(res) {
  const p = res.player || {}, f = res.features || {};
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  const arr = (v, n) => Array.from({ length: n }, (_, i) => (Array.isArray(v) ? num(v[i]) : 0));
  return {
    games: 0, matches: 0, score: num(p.score), skillShots: num(p.skillShots),
    baths: num(f.bathHits), rows: num(f.rowsDone), boils: num(f.boils),
    jackpots: num(f.jackpots), wizards: num(f.wizards), extraBalls: num(p.eb),
    mbs: arr(f.mbs, 3), modeWins: arr(f.modeWins, 6),
  };
}
function recordsStats() {
  const st = app.stats;
  if (!demo && G && G.scene !== 'over' && !G.settings.practice) return { stats: liveStats(), inProgress: 'active' };
  if (demo) {
    const res = loadResume();
    if (res && !res.practice) {
      const t = resumeTally(res);
      const merged = addTally(st, t);
      const diff = res.difficulty || 'standard';
      const best = { ...st.best, [diff]: Math.max(st.best[diff] || 0, t.score) };
      return { stats: { ...st, ...merged, best, bestWins: Math.max(st.bestWins || 0, bestWinsOf(res.features)) }, inProgress: 'resume' };
    }
  }
  return { stats: st, inProgress: null };
}
// what the Records screen and the title show, read fresh from the saves (plus the active ranked game's live tally when open mid-game)
app.progress = () => { const today = todayKey(), daily = loadDaily(today), stats = liveStats(); return { stats, rank: rankOf(stats.score), daily, today, streak: streakOf(daily.days, today) }; };
app.recordsProgress = () => { const today = todayKey(), daily = loadDaily(today), { stats, inProgress } = recordsStats(); return { stats, rank: rankOf(stats.score), daily, today, streak: streakOf(daily.days, today), inProgress }; };
app.markFactsSeen = (keys) => {
  if (!keys || !keys.length) return;
  const drop = new Set(keys), st = storageFailed() ? app.stats : loadStats();
  if (!st.factsNew || !st.factsNew.some((k) => drop.has(k))) return;
  const rest = st.factsNew.filter((k) => !drop.has(k));
  if (rest.length) st.factsNew = rest; else delete st.factsNew;
  app.stats = st;
  saveStats(st);
};
// a ball is loose: not held in a saucer or lock and not waiting in the shooter lane (the resume beat is for these only, W6-S5-03)
const looseBall = () => !demo && G.scene === 'game' && G.w.balls.some((b) => !b.held && !(b.x > 480 && b.y < 150));
app.resume = () => {
  const bonusMs = !demo && G.scene === 'bonus' && G.bonus && G.bonus.until > G.t ? Math.round(Math.max(50, (G.bonus.until - G.t) * 1000)) : 0;
  resumeAudio(bonusMs ? { bonusMs } : null);
  paused = false; acc = 0; readyWake = false; restView = null;
  screens.close();
  document.body.dataset.scene = demo ? 'title' : 'game';
  lastNow = performance.now();
  readyLeft = looseBall() ? (window.__game.readyMs ?? READY_SEC * 1000) / 1000 : 0;
  readyWait = readyLeft > 0;
  if (!(readyLeft > 0)) frozenAlpha = null;
  tableEl.focus({ preventScroll: true });
};
app.quit = () => { clearLive(true); resumeAudio(); readyLeft = 0; readyWait = false; frozenAlpha = null; readyWake = false; paused = false; acc = 0; coach.disarm(); startDemo(); screens.title(); };
// the speaker button and the M key: silence everything for this visit (nothing in the saved settings changes)
const muteBtn = $('#b-mute');
const syncMuteBtn = (btn, muted) => {
  if (!btn) return;
  btn.setAttribute('aria-pressed', String(muted));
  btn.setAttribute('aria-label', muted ? 'Sound is off: turn it back on' : 'Mute all sound');
  btn.classList.toggle('muted', muted);
};
app.isMuted = () => !!audio.muted;
app.toggleMute = () => {
  const muted = !audio.muted;
  setVolumes({ muted });
  syncMuteBtn(muteBtn, muted);
  syncMuteBtn($('#b-modal-mute'), muted);
  announce(muted ? 'Sound off' : 'Sound on');
  return muted;
};
function syncSettingsEffects(prev, explicitTier = false) {
  const s = app.settings;
  setVolumes({ sound: s.sound, music: s.music, ambience: s.ambience, volume: s.volume, sfxVol: s.sfxVol, musicVol: s.musicVol, ambienceVol: s.ambienceVol });
  document.documentElement.classList.toggle('large-type', s.textScale > 1);
  document.documentElement.style.setProperty('--text-scale', s.textScale);
  motionClasses();
  if (s.textScale !== prev.textScale) resize();   // the phone header grows with the text: the table and the fitted lines follow
  if (JSON.stringify(s.keys || null) !== JSON.stringify(prev.keys || null)) { applyKeys(s.keys); if (typeof input !== 'undefined') input.reconcileKeys('rebind'); paintKeyText(); }
  const tierChanged = s.tier !== prev.tier, retry3d = explicitTier && s.tier !== '2d' && !view3d;
  if (s.tier === '2d' && !qs.get('tier') && activeHandoff && (activeHandoff.deferred || !canHandoff3D())) cancelHandoff('flat');
  if (tierChanged && view && view.kind === '3d') { if (s.tier === '2d') { view.hide(); view = view2d; } else view.setTier(s.tier); }
  else if ((tierChanged || retry3d) && view === view2d && s.tier !== '2d') { if (!upgrading) upgradeTo3D(); else retry3dWant = true; }
  restView = null;
  document.body.dataset.view = view ? view.kind : '2d';
}
app.applySettings = (s) => {
  const prev = app.settings;
  const base = storageFailed() ? { ...prev } : loadSettings();
  const merged = { ...base, ...s };
  if ('keys' in s) { if (s.keys) merged.keys = s.keys; else delete merged.keys; }
  const tierChanged = 'tier' in s && s.tier !== prev.tier, explicitTier = 'tier' in s && Object.keys(s).length === 1;
  if (tierChanged && s.tier === 'auto') { merged.tierLearned = ''; merged.tierCap = ''; }   // choosing Automatic again starts the learning over, a tier given up included (W6-S6-01)
  app.settings = merged;
  saveSettings(app.settings);
  syncSettingsEffects(prev, explicitTier);
};
// W4-S4-12 / W4-S2-02: cancel held plunger with instant zero-fire safety, ownership clear, charge silence, Frame-1 soft spring-relax click, and 90 ms visual return glide cue
function cancelHeldPlunger() {
  clearPlungeOwner();
  setCharge(0, false, null);
  const n = G.cues.length;
  const pulled = plungerCancel(G);
  if (!(pulled > 0)) return;
  const si = G.cues.findIndex((c, k) => k >= n && c.k === 'sound' && c.name === 'plungerRelax');
  if (si >= 0) {
    const c = G.cues.splice(si, 1)[0];
    if (!demo && !document.hidden) sfx(c.name, c.v, c.x == null ? 0 : (c.x / G.T.width) * 2 - 1, { ...c, yNorm: depthOf(c) });
  }
  const ci = G.cues.findIndex((c, k) => k >= n && c.k === 'plungerCancel');
  if (ci >= 0) {
    const c = G.cues.splice(ci, 1)[0];
    if (c.ball != null) prev.delete(c.ball);
    prev.delete('pl');
    activeAutoPull = null;
    returningStroke = { ...c, t: null };
  }
}
function pause(note = '') {
  if (demo || paused || G.scene === 'over') return;
  frozenAlpha = lastAlpha;
  paused = true; acc = 0; readyLeft = 0; readyWait = false; readyWake = false; pauseAudio();
  clearLive(); pruneLive();   // W5-S5-05 / W6-S5-03 (CD-WF6-33): flush stale queue and retire active launch/coach prompt on pause
  clearPlungeOwner();
  input.releaseAll('pause', 'pause');   // W4-S2-01: flush touches/mice Maps and resync pad.prev on pause
  // keys released while paused never reach the game, so let go of everything now
  G.w.pending.length = 0;   // a flip queued for a later substep must not fire after the release
  for (const f of G.w.flippers) if (f.held) flipper(G, f.side, false);
  cancelHeldPlunger();   // a plunger held through the pause is let go without firing
  screens.pause(note); document.body.dataset.scene = 'pause';
  toastFrame(0);
  pokeHandoff();
}

// the window lost focus or the tab was hidden with a ball in play or during the end-of-ball bonus tally: the sim must not keep running unattended (W6-P-N04)
const autoPause = () => { if (!demo && !paused && ((G.scene === 'game' && (G.w.balls.length || G.timers.length)) || G.scene === 'bonus')) pause(); };
window.addEventListener('blur', autoPause);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { autoPause(); suspendAudio(); }
  else if (!paused && !screens.sharing) resumeAudio();
  else unsuspendAudio();
});

// ------------------------------------------------------------------------------------------------- Android Back guard
// Android's Back (a swipe in from either side edge, or the Back key) leaves the page, and on a tab's first page it closes the tab. The flipper
// halves and the cabinet wings reach both edges and the thumbs rest there, so a flip that starts in the gesture strip could end a game. While a
// game is on (from the first serve to the last drain, paused or not) the page keeps one extra history entry: the first Back lands on it and
// pauses the table with a line saying how to leave (or takes an open How to play / Settings / Credits back to the pause card), and the next
// Back leaves as usual. The entry is pushed from a press (Chrome skips entries pushed without one) and never put back on its own, so the guard
// costs at most one extra Back. html.android also moves the buttons out of the strips (main.css --edge-guard).
const IS_ANDROID = /Android/i.test(navigator.userAgent || '');
document.documentElement.classList.toggle('android', IS_ANDROID);
const BACK_NOTE = 'Go back again to leave the table.';
const BG = { android: IS_ANDROID, armed: false, skip: 0, arms: 0, caught: 0 };
const onGuardEntry = () => { try { return !!(history.state && history.state.hsgGuard); } catch { return false; } };
const backGuardLive = () => BG.android && !demo && G.scene !== 'over';
function armBackGuard() {
  if (BG.armed || !backGuardLive()) return;
  try { history.pushState({ hsgGuard: 1 }, ''); BG.armed = true; BG.arms++; } catch { /* history locked (a sandboxed frame) */ }
}
function disarmBackGuard() {
  if (!BG.armed) return;
  BG.armed = false;
  // step off the entry, so the next Back leaves at once instead of landing on a guard that no longer guards a game
  if (onGuardEntry()) { BG.skip++; try { history.back(); } catch { BG.skip--; } }
}
// after the press's own handler, so the Play or Continue press that starts a game arms it
for (const ev of ['pointerup', 'click', 'keydown']) document.addEventListener(ev, () => { if (BG.android && !BG.armed) setTimeout(armBackGuard, 0); }, { passive: true, capture: true });
window.addEventListener('popstate', () => {
  const was = BG.armed;
  BG.armed = onGuardEntry();
  if (BG.skip) { BG.skip--; return; }
  if (!was || BG.armed) return;
  BG.caught++;
  if (!backGuardLive()) return;
  if (paused && screens.current && screens.current !== 'pause') { screens.pause(); return; }   // Back closes the open dialog, as Esc does
  if (paused) screens.pause(BACK_NOTE);
  else pause(BACK_NOTE);   // lets go of the flippers and a pulled plunger, and stops the clock
  announce(BACK_NOTE, 'urgent');
});
window.addEventListener('pageshow', () => { BG.armed = onGuardEntry(); BG.skip = 0; });

// ------------------------------------------------------------------------------------------------- input
// The sim time an input event belongs to. The offset is capped like a frame's step (MAX_DT), so an event never lands
// past the end of the frame that will run it.
function simTimeFor(ts) {
  const now = G.w.tick * TICK;
  const t = now + acc + Math.min(MAX_DT, Math.max(0, (ts - lastNow) / 1000));
  return Math.max(now, t);
}
// Haptics (S1-09 / W4-S2-02 / W4-S2-03): weight-tiered pulses on phone (navigator.vibrate) and distinct strong/weak
// dual-rumble on gamepad, prioritizing heavier hits over the 35 ms gap. Off in demo, pause, reduced motion, or Vibration Off.
const modeShort = (i) => MODES[i].short[0] + MODES[i].short.slice(1).toLowerCase();   // one short name for a mode: the grid, the plates and the mode line (S2-08)
const HAPTIC = {
  target: { p: 8, s: 0.25, w: 0.35, prio: 1 },
  flip: { p: 10, s: 0.35, w: 0.20, prio: 2 },
  plunger: { p: 12, s: 0.45, w: 0.30, prio: 2 },
  kick: { p: 12, s: 0.45, w: 0.30, prio: 2 },
  flipHit: { p: 10, pMax: 16, s: 0.40, sMax: 0.65, w: 0.25, wMax: 0.40, minV: 0.35, prio: 2 },
  bumper: { p: 15, s: 0.55, w: 0.40, prio: 3 },
  sling: { p: 15, s: 0.55, w: 0.40, prio: 3 },
  nudge: { p: 18, s: 0.70, w: 0.30, prio: 4 },
  kickback: { p: [18, 25, 18], s: 0.75, w: 0.50, prio: 5 },
  lock: { p: [18, 25, 18], s: 0.70, w: 0.50, prio: 5 },
  boil: { p: [20, 25, 25], s: 0.80, w: 0.60, prio: 6 },
  warning: { p: [20, 40, 20], s: 0.80, w: 0.60, prio: 6 },
  jackpot: { p: [20, 30, 30], s: 0.85, w: 0.65, prio: 7 },
  multiball: { p: [20, 30, 30], s: 0.85, w: 0.65, prio: 7 },
  superJackpot: { p: [22, 30, 30], s: 0.90, w: 0.70, prio: 8 },
  valleyCollect: { p: [22, 30, 30], s: 0.90, w: 0.70, prio: 8 },   // W6-S5-04: the Valley's collects have their own cues; they buzz as the Super Jackpot they used to play
  valleySuperCollect: { p: [22, 30, 30], s: 0.90, w: 0.70, prio: 8 },
  wizard: { p: [24, 30, 30], s: 0.95, w: 0.75, prio: 8 },
  tilt: { p: [25, 50, 25], s: 1.00, w: 0.80, prio: 9 },
};
const CLIMAX_CUES = new Set(['boil', 'lock', 'superJackpot', 'valleyCollect', 'valleySuperCollect', 'jackpot', 'multiball', 'wizard']);
const BURST_CUES = new Set(['skill', 'combo', 'extraBall', 'complete']);
const NUDGE_DIR = { left: 'nudgeL', right: 'nudgeR', up: 'nudgeU' };
const HAPTIC_GAP = 35;   // ms between pulses: a bumper frenzy is a buzz, not a queue; heavier hits preempt lighter ones
let hapticAt = 0, hapticPrio = 0;
function haptic(name, v = 1) {
  const h = HAPTIC[name];
  if (!h || demo || paused || !app.settings.haptics || reducedMotion()) return;
  const vel = Math.max(0, Math.min(1, v == null ? 1 : v));
  if (h.minV != null && vel < h.minV) return;
  const t = performance.now();
  if (t - hapticAt < HAPTIC_GAP && h.prio <= hapticPrio) return;
  hapticAt = t; hapticPrio = h.prio;
  const u = h.minV != null ? (vel - h.minV) / Math.max(0.01, 1 - h.minV) : 1;
  const p = h.pMax != null ? Math.round(h.p + (h.pMax - h.p) * u) : h.p;
  const s = h.sMax != null ? +(h.s + (h.sMax - h.s) * u).toFixed(2) : h.s;
  const w = h.wMax != null ? +(h.w + (h.wMax - h.w) * u).toFixed(2) : h.w;
  try {
    const pad = coach.kind === 'pad' && navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g && g.connected && g.vibrationActuator) : null;
    if (pad) pad.vibrationActuator.playEffect('dual-rumble', { duration: Array.isArray(p) ? p.reduce((a, b) => a + b, 0) : p, strongMagnitude: s, weakMagnitude: w });
    else if (navigator.vibrate) navigator.vibrate(p);
  } catch { /* haptics are optional */ }
}
applyKeys(app.settings.keys);   // the keys the player chose in Settings, if any
const input = createInput(tableEl, {
  menuMode() { return !!screens.current; },   // the gamepad steers every menu, including Initials Entry (W5-P-N01)
  menu(cmd) {
    if (screens.sharing) return;
    if (screens.current === 'entry') { if (screens.entryPad) screens.entryPad(cmd); return; }
    if (cmd === 'back') this.action('pause', true, performance.now(), 'pad');
    else screens.navigate(cmd);
  },
  menuScroll(dy) { if (!screens.sharing && screens.scrollMenu) screens.scrollMenu(dy); },
  buttonAction() {
    const act = document.activeElement;
    if (act && act.tagName === 'BUTTON') return act === launchBtn && !screens.current ? 'plunge' : 'native';
  },
  wantsKeys(a) {
    if (screens.sharing) return false;
    if (a === 'mute') {
      if (screens.current === 'entry' || screens.capturingKey) return false;
      const act = document.activeElement;
      if (act && (act.tagName === 'SELECT' || act.tagName === 'TEXTAREA' || (act.tagName === 'INPUT' && act.type !== 'range'))) return false;
      return true;
    }
    if (screens.current === 'entry') return a === 'flipL' || a === 'flipR' || a === 'pause';
    return !screens.current || a === 'pause';
  },
  touchActive() { return !screens.current && !paused && !screens.sharing; },
  wingsActive() { return !touchChip(); },   // the cabinet panels stand beside the table, not over it
  action(a, down, ts, src) {
    if (screens.sharing) return;
    if (src === 'key' || src === 'touch' || src === 'mouse' || src === 'pad') unlock();
    if (src === 'key' || src === 'touch' || src === 'pad') coach.setKind(src);
    if (a === 'tips') { if (down) coach.skip(); return; }
    if (a === 'mute') { if (down) app.toggleMute(); return; }
    if (screens.current === 'entry') { if (down && src === 'key' && screens.entryKey) screens.entryKey(a); return; }
    if (a === 'pause') {
      if (!down) return;
      if (screens.current === 'pause') app.resume();
      else if (paused) screens.pause();              // Esc backs out of settings or help to the pause menu
      else if (screens.current && demo) screens.title();
      else if (!demo) pause();
      return;
    }
    if (paused || demo || screens.current) return;
    if (down && readyLeft > 0 && (a === 'flipL' || a === 'flipR' || a === 'plunge' || a.startsWith('nudge'))) endReady();   // W6-S5-03 / W4-S1-06: the hands are back: release play time and apply the press now
    // W5-S1-01 / W5-S4-03: after 0.65 s of the post-game wait, a flipper, Enter/Space or any table tap skips straight to Game Over / Initials
    if (overShow && G.scene === 'over') {
      const tapSkip = (src === 'touch' || src === 'mouse') && a.startsWith('nudge');
      if (down && (a === 'flipL' || a === 'flipR' || a === 'plunge' || tapSkip) && now() >= overReadyAt) overShow();
      return;
    }
    if (a === 'flipL' || a === 'flipR') {
      const n = G.cues.length;
      flipper(G, a === 'flipL' ? 'L' : 'R', down, simTimeFor(ts));
      if (down) {
        coach.note('flip');
        // the flip is heard and felt now, not on the next sim step (S5-20): its cue is taken out of the queue so it does not sound twice
        const at = G.cues.findIndex((c, k) => k >= n && c.k === 'sound' && c.name === 'flip');
        if (at >= 0) { const c = G.cues.splice(at, 1)[0]; sfx(c.name, c.v, c.x == null ? 0 : (c.x / G.T.width) * 2 - 1, { ...c, yNorm: depthOf(c) }); haptic('flip'); }   // only a flip that happened (not on a tilted table)
      }
    }
    else if (a === 'plunge') {
      if (down) {
        if (plungeOwner !== null && !G.w.plunger.holding) clearPlungeOwner();
        if (plungeOwner !== null && plungeOwner !== src) return;   // W4-S2-02: foreign source cannot steal active draw
        if (plunger(G, true)) plungeOwner = src;
      } else if (src === 'blur' || src === 'pause' || src === 'menu') {
        cancelHeldPlunger();
      } else if (src === 'rebind') {
        if (plungeOwner === 'key') cancelHeldPlunger();
      } else if (src === 'padLoss') {
        if (plungeOwner === 'pad') cancelHeldPlunger();
      } else if (plungeOwner === src) {
        clearPlungeOwner();
        plunger(G, false);
        syncAsyncPlunge();
      }
    }
    else if (down && a.startsWith('nudge')) { coach.note('nudge'); nudge(G, { nudgeL: 'left', nudgeR: 'right', nudgeU: 'up' }[a]); }
  },
}, [$('#glass'), $('#side')]);
// on-screen buttons
// The Launch button holds the pull while the finger is on it. Sliding off it (or the touch being taken away) lets the pull go
// without firing the ball (S6-14); lifting the finger on the button fires. The pointer is captured, so a thumb that drifts a little
// still counts as on it until it is LAUNCH_SLOP px past the button's edge (W6-S5-02).
const LAUNCH_SLOP = 20;
const launchBtn = $('#b-launch'), launchLbl = launchBtn.querySelector('.lbl');
const abortLaunch = (e) => {
  if (launchPtr === null || (e && e.pointerId !== launchPtr)) return;
  const owned = plungeOwner === 'ptr:' + launchPtr;
  launchPtr = null;
  if (owned && !demo && !paused) cancelHeldPlunger();
};
launchBtn.addEventListener('pointerdown', (e) => {
  unlock(); coach.setKind(e.pointerType === 'touch' || app.touch ? 'touch' : 'key');
  e.preventDefault();
  if (demo || paused || screens.current || screens.sharing) return;
  if (plungeOwner !== null && !G.w.plunger.holding) clearPlungeOwner();
  if (plungeOwner !== null) return;   // W4-S2-02: second pointer or foreign press cannot steal active draw
  if (!plunger(G, true)) return;
  endReady();
  launchPtr = e.pointerId; plungeOwner = 'ptr:' + e.pointerId;
  try { launchBtn.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
});
launchBtn.addEventListener('pointermove', (e) => {
  if (e.pointerId !== launchPtr) return;
  const r = launchBtn.getBoundingClientRect();
  if (e.clientX < r.left - LAUNCH_SLOP || e.clientX > r.right + LAUNCH_SLOP || e.clientY < r.top - LAUNCH_SLOP || e.clientY > r.bottom + LAUNCH_SLOP) abortLaunch(e);
});
launchBtn.addEventListener('pointerup', (e) => {
  if (launchPtr === null || e.pointerId !== launchPtr) return;
  const owned = plungeOwner === 'ptr:' + launchPtr;
  launchPtr = null;
  if (owned && !demo && !paused) { clearPlungeOwner(); plunger(G, false); syncAsyncPlunge(); }
});
launchBtn.addEventListener('pointercancel', abortLaunch);
launchBtn.addEventListener('lostpointercapture', abortLaunch);
launchBtn.addEventListener('pointerleave', abortLaunch);
matchMedia('(orientation: portrait)').addEventListener('change', () => {
  if (!demo && !paused) cancelHeldPlunger();
  else clearPlungeOwner();
});
window.addEventListener('blur', () => {
  if (launchPtr !== null && !demo && !paused) cancelHeldPlunger();
  else launchPtr = null;
});
muteBtn.addEventListener('click', () => { unlock(); app.toggleMute(); tableEl.focus({ preventScroll: true }); });
$('#b-menu').addEventListener('click', () => { unlock(); if (demo) screens.title(); else pause(); });

app.onPortalOpen = () => { input.releaseAll(null, 'blur'); cancelHeldPlunger(); pauseAudio(); pruneLive(); };
app.onPortalClose = () => { input.releaseAll(); input.syncPad(); if (!paused && !document.hidden) resumeAudio(); };
app.onScreenChange = (cur) => {
  if (cur) pruneLive();
  if (cur && cur !== 'pause') {
    input.releaseAll(null, 'menu');
    if (plungeOwner !== null) cancelHeldPlunger();
    if (!demo) {
      G.w.pending.length = 0;
      for (const f of G.w.flippers) if (f.held) flipper(G, f.side, false);
    }
  }
  input.syncPad();
};
const screens = createScreens($('#screens'), app);

// ------------------------------------------------------------------------------------------------- first-game tips (S2-01)
// Shown on the first serve of a newcomer's first game (settings.tipsSeen is false); a settings record from before the tips
// counts as seen. The reserved apron or cabinet rail stays clear of the entire playfield.
const coachEl = $('#coach'), coachSkip = $('#coach-skip');
coachEl.addEventListener('animationend', (e) => { if (e.animationName === 'coach-swap') coachEl.classList.remove('swap'); });
const coachTag = (id = coach.stepId) => ({ coach: id, step: coach.step, dev: coach.kind, gen: gameGen, ball: G.player.ball, serveId: G.ball.serveId, launch: id === 'plunge' });
const coach = createCoach({
  show(text, id) {
    const swapped = !coachEl.hidden && coachEl.dataset.step !== id;
    $('#coach-text').textContent = text; coachEl.dataset.step = id; coachSkip.textContent = coach.kind === 'key' ? 'Skip (T)' : 'Skip';
    coachSkip.setAttribute('aria-label', coach.kind === 'key' ? 'Skip tips (T)' : 'Skip tips');
    $('#b-launch').classList.toggle('coached', id === 'plunge');
    const vis = !paused && !screens.current; uiCache.coach = vis; coachEl.hidden = !vis; document.body.classList.toggle('coaching', vis);
    if (vis && swapped && !reducedMotion()) { coachEl.classList.remove('swap'); void coachEl.offsetWidth; coachEl.classList.add('swap'); }
    else if (!vis || reducedMotion()) coachEl.classList.remove('swap');
    for (const q of liveQ) if (q.tag && q.tag.coach === id && q.tag.gen === gameGen) { q.text = text; q.tag.dev = coach.kind; }
    if (liveCurTag && liveCurTag.coach === id && liveCurTag.gen === gameGen && liveCurTag.dev !== coach.kind) {
      liveCurTag.dev = coach.kind;
      if (isLiveTagValid(liveCurTag)) live.textContent = text;
    }
    pruneLive();
  },
  hide() { coachEl.hidden = true; coachEl.classList.remove('swap'); uiCache.coach = false; document.body.classList.remove('coaching'); $('#b-launch').classList.remove('coached'); pruneLive(); },
  say(text) { announce(text, 'prio', coachTag()); },
  done() { pruneLive(); app.applySettings({ tipsSeen: true }); },
});
coach.kind = app.touch ? 'touch' : 'key';
coachSkip.addEventListener('click', () => { coach.skip(); tableEl.focus({ preventScroll: true }); });
app.showTipsAgain = () => { app.applySettings({ tipsSeen: false }); };
let coachLastBath = 0, coachLastLocks = 0, coachLastSpa = false, coachLastMode = false, coachOutlaneSeen = false;
function coachStep() { return coach.active && !paused && !screens.current ? coach.stepId : null; }
function coachFrame() {
  if (!coach.active && !coach.armed && !app.settings.tipsSeen && !demo && !paused && G.scene === 'game' && !screens.current && launchReady(G) && !G.cues.some((c) => c.k === 'serve')) {
    coachLastBath = G.f.bathHits; coachLastLocks = G.f.locks; coachLastSpa = G.f.spa.some(Boolean); coachLastMode = !!G.mode; coachOutlaneSeen = false;
    coach.start(G.t, G.player.ball);
  }
  if (!coach.active && !coach.armed) return;
  if (demo) { coach.disarm(); return; }
  // W1-S4-03 / W1-S5-02 / W2-P-N01 / W2-S4-02 / Ruling 45: contextual event triggers across the newcomer's first game; defer later tips when cabinet space is occupied by a goal toast and revalidate live single-ball lock availability
  const inMode = !!G.mode, manual = G.ball.inLane, inShooter = G.w.balls.some((b) => !b.held && b.x > 480 && b.y < 150), inLane = manual || inShooter, occupied = !toastEl.hidden, defer = inMode || inLane || !G.w.balls.length || occupied;
  const liveBalls = G.w.balls.filter((b) => !(b.held && b.held.drained)).length;
  const lockReady = !G.mb && liveBalls <= 1 && (G.f.locksLit > 0 || !!G.f.lockLit);
  if (!coachLastSpa && G.f.spa.some(Boolean)) { coachLastSpa = true; coach.trigger('lane', G.t, defer); }
  if (G.f.bathHits > coachLastBath) { coachLastBath = G.f.bathHits; coach.note('bathhouse'); coach.trigger('row', G.t, defer); }
  if (G.mode) { coach.note('vapors'); if (!coachLastMode) { coachLastMode = true; if (!coach.active) coach.trigger('mode', G.t, inLane || !G.w.balls.length || occupied); } }
  else if (coachLastMode) { coachLastMode = false; }
  if (G.f.locks > coachLastLocks) { coachLastLocks = G.f.locks; coach.note('lock', lockReady); }
  if (lockReady) coach.trigger('lock', G.t, defer, lockReady);
  if (!coachOutlaneSeen && G.w.balls.some((b) => !b.held && b.layer === LAYER.FIELD && b.y > 140 && b.y < 320 && (b.x < 75 || b.x > G.T.width - 75) && b.vy < -60)) {
    coachOutlaneSeen = true; coach.trigger('nudge', G.t, defer);
  }
  coach.poll({ t: G.t, lane: inLane, balls: G.w.balls.length, ball: G.player.ball, inMode, lockReady, busy: occupied, manual, returned: !manual && inShooter });
  const show = coach.active && !paused && !screens.current;
  if (show !== uiCache.coach) { uiCache.coach = show; coachEl.hidden = !show; document.body.classList.toggle('coaching', show); }
  pruneLive();
}
// Stay in the table's input subtree on the portrait apron and in the button rail on wide screens.
function dockCoach() {
  const home = touchChip() ? tableEl : $('#side');
  if (coachEl.parentNode !== home) home.appendChild(coachEl);
}

// the key names the cabinet hint, the table's screen-reader line and the first-game tips show: the usual ones, or the player's own
const hintEl = $('.controls-hint'), helpEl = $('#table-help'), hintHTML = hintEl.innerHTML, helpText = helpEl.textContent;
function paintKeyText() {
  const custom = customKeys(), k = (a) => keyName(KEYS[a][0]);
  hintEl.innerHTML = custom ? `<span><kbd>${k('flipL')}</kbd> <kbd>${k('flipR')}</kbd> flippers</span><span>hold <kbd>${k('plunge')}</kbd> plunge</span><span><kbd>${k('nudgeL')}</kbd> <kbd>${k('nudgeR')}</kbd> <kbd>${k('nudgeU')}</kbd> nudge · <kbd>Esc</kbd> pause</span>` : hintHTML;
  helpEl.textContent = custom ? `Pinball table. Keep the ball in play with the left and right flippers, hit targets to light bathhouses and start modes, and score as much as you can. Hold ${k('plunge')} or the Launch button to pull the plunger and release to fire. ${k('flipL')} and ${k('flipR')} flip; ${k('nudgeL')}, ${k('nudgeR')} and ${k('nudgeU')} nudge; Escape pauses. On a touch screen, tap the lower left or right half of the table to flip. A tap or click in the top part of the table nudges, and repeated nudges earn tilt warnings, then a tilt. Callouts, the ball number and your score at the end of each ball are announced.` : helpText;
  setTipKeys(custom ? { plunge: k('plunge'), flip: `${k('flipL')} or ${k('flipR')}`, nudge: `${k('nudgeL')}, ${k('nudgeR')} or ${k('nudgeU')}` } : { plunge: 'Space', flip: 'Z or /', nudge: 'X, . or ↑' });
}
paintKeyText();

// ------------------------------------------------------------------------------------------------- cues
const FACT_BY_TEXT = new Map(Object.entries(FACTS).map(([k, f]) => [f.text, k]));
function noteFact(text) {
  if (!text || demo || G.settings.practice) return;
  const k = FACT_BY_TEXT.get(text);
  if (!k) return;
  const st = storageFailed() ? app.stats : loadStats();
  const list = (st.facts ||= []);
  app.stats = st;
  if (!list.includes(k)) {
    list.push(k);
    const fresh = (st.factsNew ||= []);
    if (!fresh.includes(k)) fresh.push(k);
    saveStats(st);
  }
}
function now() { return renderClock != null ? renderClock : playClock; }
const depthOf = (c) => (c && c.y != null ? Math.max(0, Math.min(1, c.y / G.T.height)) : null);

const mbKindOf = (c) => {
  const a = c && c.anim;
  if (a && typeof a === 'object' && a.id) return a.id;
  const t = (c && c.text) || '', s = (c && c.sub) || '';
  if (t.startsWith('ARLINGTON') || s === 'RAMP JACKPOTS') return 'arlington';
  if (t.startsWith('GRAND SOAK') || s.includes('BATHHOUSES')) return 'soak';
  return null;
};
function isLiveTagValid(tag, game = G) {
  if (!tag) return true;
  const g = game && game.player ? game : G;
  if (g.scene !== 'game' || g.player.tilted) return false;
  if (typeof tag === 'object') {
    if (tag.coach) {
      if (demo || paused || screens.current || screens.sharing || tag.gen !== gameGen || !coach.active || coach.skipped || coach.stepId !== tag.coach || coach.step !== tag.step) return false;
      return tag.launch ? g.player.ball === tag.ball && g.ball.serveId === tag.serveId && launchReady(g) : true;
    }
    if (tag.serve === 'launch') return !demo && !paused && !screens.current && !screens.sharing && tag.gen === gameGen && g.player.ball === tag.ball && g.ball.serveId === tag.serveId && launchReady(g);
    if (tag.kind) return isOppLive(g, tag.kind, tag.id);
    if (tag.scene === 'mode') return !!(g.mode && g.mode.id === tag.id && g.mode.paused == null);
    if (tag.scene === 'multiball') return !!(g.mb && !g.mb.cooldown && g.mb.kind !== 'valley' && (!tag.id || g.mb.kind === tag.id));
    if (tag.scene === 'wizard') return !!(g.mb && g.mb.kind === 'valley' && !g.mb.cooldown);
    return true;
  }
  if (tag === 'vaporsEntitle') return !!((g.mb && g.mb.kind === 'soak' && g.mb.superLit) || (g.mode && g.mode.id === 'raid' && g.mode.phase === 2));
  if (tag === 'superLit') return !!(g.mb && g.mb.kind === 'soak' && g.mb.superLit);
  if (tag === 'raidHurry') return !!(g.mode && g.mode.id === 'raid' && g.mode.phase === 2);
  if (tag === 'arlingtonJpLit') return !!(g.mb && g.mb.kind === 'arlington' && g.mb.jackpotLit);
  if (tag === 'valleySuperCollect') return !!(g.mb && g.mb.kind === 'valley' && !g.mb.cooldown && g.mb.superCollect);
  if (tag === 'lockLit') return g.f.locksLit > 0;
  if (tag === 'ebLit') return g.f.ebsLit > 0;
  if (tag === 'grandSoakLit') return !!g.f.grandSoakLit;
  if (tag === 'wizardLit') return !!g.f.wizardLit;
  if (tag === 'mbRestart') return multiballRescueActive(g);
  return true;
}
function dmdTag(c) {
  if (!c) return null;
  if (c.opp) return c.opp;
  if (c.retire) return c.retire;
  const a = c.anim, k = typeof a === 'string' ? a : a && a.kind;
  if (k === 'mode') return a && a.id ? { scene: 'mode', id: a.id } : null;
  if (k === 'derby') return { scene: 'mode', id: 'derby' };
  if (k === 'multiball') return { scene: 'multiball', id: mbKindOf(c) };
  if (k === 'wizard') return { scene: 'wizard' };
  if (c.text === 'SUPER JACKPOT LIT') return 'superLit';
  if (c.text === 'HURRY UP' && c.sub === 'SHOOT THE VAPORS') return 'raidHurry';
  if (c.text === 'JACKPOT IS LIT' && c.sub === 'SHOOT THE RAMP') return 'arlingtonJpLit';
  if (c.text === 'ROW SUPER COLLECT') return 'valleySuperCollect';
  if (c.text === 'WRONG SIDE') return { scene: 'mode', id: 'tub' };
  if (c.text === 'LOCK IS LIT') return 'lockLit';
  if (c.text === 'EXTRA BALL LIT' || c.text === 'EXTRA BALL IS LIT' || (c.text === 'FIFTH SEASON' && c.sub === 'EXTRA BALL IS LIT')) return 'ebLit';
  if (c.text === 'GRAND SOAK LIT') return 'grandSoakLit';
  if (c.text === 'VALLEY IS LIT' || (c.text === 'VALLEY OF THE VAPORS' && c.sub === 'IS LIT AT THE VAPORS')) return 'wizardLit';
  if (c.text === 'MULTIBALL RESTART' || c.text === 'RESTART MULTIBALL') return 'mbRestart';
  return null;
}
function isDmdValid(c, game = G) {
  if (!c) return false;
  const g = game && game.player ? game : G;
  if (g.player.tilted && (c.prio || 0) < 4 && c.text !== 'TILT' && c.text !== 'GAME OVER' && c.text !== 'NO BONUS') return false;
  return isLiveTagValid(dmdTag(c), g);
}
function pruneLive() {
  for (let i = liveQ.length - 1; i >= 0; i--) {
    if ((G.player.tilted && liveQ[i].kind !== 'flush') || !isLiveTagValid(liveQ[i].tag)) liveQ.splice(i, 1);
  }
  if (liveCurTag && !isLiveTagValid(liveCurTag)) {
    liveCurTag = null;
    clearTimeout(liveTimer); liveTimer = 0;
    if (liveQ.length) pumpLive();
    else live.textContent = '';
  }
}
function pruneSpentCues() {
  if (dmd.prune(isDmdValid)) dmdPruned = true;
  pruneLive();
}

function routeCues() {
  const start = effects.length;
  const dmdCues = [];
  const flushDmd = () => {
    if (!dmdCues.length) return;
    for (const c of batchDmdCues(dmdCues)) {
      if (!demo) {
        if (!isDmdValid(c)) continue;
        if (!dmd.push(c, isDmdValid)) continue;
        const msg = c.live || (c.text + (c.sub ? '. ' + c.sub : ''));
        const kind = c.text === 'TILT' ? 'flush' : c.text === 'DANGER' || c.text === 'LAST WARNING' ? 'urgent' : (c.prio || 0) <= 1 ? 'routine' : 'prio';
        announce(msg, kind, dmdTag(c));
      } else if (c.prio >= 3) {
        dmd.push(c);
      }
    }
    dmdCues.length = 0;
  };
  for (const c of G.cues) {
    switch (c.k) {
      case 'dmd': if (c.openLane && G.ball.inLane) c.text = 'BALL 1 · LANE ' + 'SPA'[G.ball.skillLane]; if (!demo) { noteFact(c.sub); noteFact(c.text); } dmdCues.push(c); break;
      case 'sound': if (c.name === 'plungerHit') effects.push({ k: 'plungerHit', t: now() }); if (demo) sfx(c.name, c.v, c.x == null ? 0 : (c.x / G.T.width) * 2 - 1, { ...c, yNorm: depthOf(c), demo: true }); else { const hHint = c.name === 'modeStart' && G.mode ? { scene: 'mode', modeId: G.mode.id } : c.name === 'multiball' && G.mb ? { scene: mbScene(G.mb.kind), modeId: G.mb.kind === 'valley' ? null : G.mb.kind } : null; sfx(c.name, c.v, c.x == null ? 0 : (c.x / G.T.width) * 2 - 1, { ...c, ...hHint, yNorm: depthOf(c) }); if (c.name !== 'flip') haptic(c.name, c.v); if (CLIMAX_CUES.has(c.name) || BURST_CUES.has(c.name)) { const sw = c.sw || (c.name === 'skill' ? 'lane' + 'SPA'[G.ball.skillLane] : c.name === 'multiball' && G.mb ? (G.mb.kind === 'soak' ? 'vapors' : 'lock') : null); const fxObj = { k: CLIMAX_CUES.has(c.name) ? 'climax' : 'burst', name: c.name, sw, cause: c.cause || null, kind: G.mb ? G.mb.kind : null, lane: G.ball.skillLane, t: now() }; const at = visualOrigin(fxObj, SW_AT); if (at) { fxObj.x = at.x; fxObj.y = at.y; } else if (c.x != null) { fxObj.x = c.x; if (c.y != null) fxObj.y = c.y; } effects.push(fxObj); } if (c.name === 'boil' || c.name === 'boilCool') { applyAudioMix(); checkGoals(); } if (c.name === 'outlane' && coach.armed) { coachOutlaneSeen = true; coach.trigger('nudge', G.t, !!G.mode || !toastEl.hidden); } if (c.name === 'modeHit' && coach.active) coach.note('modeHit'); } break;   // pan by x, subtle depth attenuation by y; visual payoff position resolves separately via shared visualOrigin (W3-S2-04 / W4-S3-03)
      case 'flash': { const sw = c.hole || c.name, at = visualOrigin({ ...c, sw }, SW_AT); effects.push({ ...c, sw, cause: c.cause || null, ...(at ? { x: at.x, y: at.y } : null), t: now() }); break; }
      case 'autoPull': if (!reducedMotion() && c.ball != null) activeAutoPull = { ball: c.ball, startT: G.t, dur: c.dur || 0.18, strength: c.strength || 0.82 }; effects.push({ ...c, t: now() }); break;
      case 'steam': effects.push({ ...c, sw: 'bumper' + ((c.i | 0) + 1), cause: c.cause || null, t: now() }); break;
      case 'spin': case 'kick': effects.push({ ...c, t: now() }); break;
      case 'kickPrep': effects.push({ ...c, t: now(), startT: G.t }); break;
      case 'kickback': { const at = KICK_AT[c.side]; effects.push({ ...c, sw: c.side === 'L' ? 'outL' : 'outR', cause: c.cause || null, ...(at ? { x: at.x, y: at.y } : null), t: now() }); if (!demo) { haptic('kickback'); if (coach.armed) { coachOutlaneSeen = true; coach.trigger('nudge', G.t, !!G.mode || !toastEl.hidden); } } break; }   // outlane solenoid flasher, camera kick & haptic (W3-S4-09 / W4-S2-02)
      case 'nudge': if (!demo && !reducedMotion()) effects.push({ k: 'shake', dir: NUDGE_DIR[c.dir] || c.dir || 'nudgeU', t: now() }); break;   // W4-S2-02: only live nudges shake the camera (never tilted or bonus)
      case 'search': effects.push({ ...c, cause: c.cause || null, t: now() }); if (!demo) haptic('kick'); break;   // W4-S2-02 / W4-S4-03: ball search solenoid twitch + haptic (ballSearch audio emitted from rules.js)
      case 'slowmo': if (!c.others && !reducedMotion() && (!TEST || window.__game.slowmo)) { timeScale = 0.35; slowLeft = (c.ms || 500) / 1000; if (!demo) slowmoDip(c.ms || 500); } break;
      case 'mode': if (!demo) { if (c.on && c.id === 'derby') sfx('derbyBugle'); applyAudioMix(); if (G.mb && !G.mb.cooldown) startMusic(mbScene(G.mb.kind), G.mb.kind === 'valley' ? null : G.mb.kind); else if (c.on) startMusic('mode', c.id, { fade: 0.7, quantize: 'half' }); else startMusic('main', null); checkGoals(); } break;
      case 'mb': if (!demo) { applyAudioMix(); if (c.on) startMusic(mbScene(c.kind), c.kind === 'valley' ? null : c.kind, { now: true, fade: 0.6 }); else startMusic(G.mode ? 'mode' : 'main', G.mode ? G.mode.id : null); checkGoals(); } break;
      case 'serve': flushDmd(); if (!demo) { pruneLive(); unduckMusic('bonus'); announce('Ball ' + G.player.ball + ' of ' + G.player.ballsPerGame + '. ' + (G.player.ball === 1 && !G.player.score ? 'First mode: ' + MODES[nextModeIndex(G.f)].name.toLowerCase() + '. ' : '') + 'Launch is ready.', 'prio', serveTag()); if (!c.resumed) saveBoundary(); } break;
      case 'bonus': flushDmd(); if (!demo) { announce('Ball ' + G.player.ball + ' over. Bonus ' + fmt(c.total) + '. Score ' + fmt(G.player.score), 'prio'); duckMusic(6, Math.round(Math.max(0.8, (c.until - c.t0) || 2.6) * 1000), 'bonus'); } break;
      case 'over': flushDmd(); if (!demo) { unduckMusic('bonus'); announce('Game over. Final score ' + fmt(c.score), 'urgent'); gameOverFlow(c); } else setTimeout(() => demo && startDemo(), 1500); break;
      case 'tilt': flushDmd(); activeAutoPull = null; G.w.pending.length = 0; input.flushSides(); if (!demo) { if (!live.textContent.startsWith('TILT')) clearLive(); else liveQ.length = 0; } effects.push({ k: 'tilt', t: now() }); break;
    }
  }
  flushDmd();
  pruneSpentCues();
  G.cues.length = 0;
  if (effects.length === start) return;
  // W3-S2-04 / W4-S3-04: fold same-cause and same-switch peaks on this tick (climax > burst/kickback > flash)
  // so one contact produces one leading peak without dropping kinetic recoil/nameFlash.
  const bestByKey = Object.create(null);
  for (let i = start; i < effects.length; i++) {
    const e = effects[i], r = ACCENT_RANK[e.k] || 0;
    const sw = e.sw || e.hole || e.name || '';
    if (sw) e.region = accentRegion(sw);
    if (!r) continue;
    const keys = [];
    if (e.cause) keys.push('c:' + e.cause);
    if (sw) keys.push('s:' + sw);
    let lost = false;
    for (const key of keys) {
      const prev = bestByKey[key];
      if (prev && r < prev.r) { lost = true; break; }
    }
    if (lost) { e.coalesced = true; continue; }
    for (const key of keys) {
      const prev = bestByKey[key];
      if (prev && prev.e !== e) prev.e.coalesced = true;
      bestByKey[key] = { e, r };
    }
  }
  if (effects.length - start > 1) {
    const slice = effects.slice(start);
    slice.sort((a, b) => (a.coalesced ? 0 : ACCENT_RANK[a.k] || 0) - (b.coalesced ? 0 : ACCENT_RANK[b.k] || 0));
    for (let k = 0; k < slice.length; k++) effects[start + k] = slice[k];
  }
  const still = reducedMotion();
  const heldCause = Object.create(null), heldSw = Object.create(null);
  for (let i = start; i < effects.length; i++) {
    const e = effects[i];
    if (still) e.still = true;
    const rank = ACCENT_RANK[e.k] || 0, dur = accentDuration(e);
    if (dur) e.until = e.t + (still ? 1 / 3 : dur);
    if (still || !rank || e.coalesced) continue;
    // W4-S3-02 / W4-S3-04: hold rapid same-switch repeats (< 1/3 s) and merge regional retriggers to <= 3 visible peaks/s per region.
    let regPeaks = 0;
    for (let j = i - 1; j >= 0; j--) {
      const p = effects[j], age = e.t - p.t;
      if (age >= 1) break;
      const pRank = ACCENT_RANK[p.k] || 0;
      if (age < 0 || !pRank || p.still || p.coalesced) continue;
      const sameSw = !!(e.sw && p.sw === e.sw);
      const sameReg = !!(e.region && p.region === e.region);
      if (!sameSw && !sameReg) continue;
      if (sameSw && p.heldLight && e.t < p.until) {
        if (!(rank === 3 && pRank < 3 && regPeaks < 2)) {
          e.joined = e.heldLight = true;
          e.until = Math.max(p.until, e.t + 1 / 3);
          break;
        }
      }
      if (p.joined) continue;
      if (sameReg && ++regPeaks === 2) {
        e.heldLight = true;
        e.until = Math.max(e.t + 1 / 3, p.t + 1);
        break;
      }
      if (sameSw && age < 1 / 3 && !(rank === 3 && pRank < 3)) {
        p.heldLight = e.heldLight = e.joined = true;
        e.until = e.t + 1 / 3;
      }
    }
    if (e.heldLight) {
      if (e.cause) heldCause[e.cause] = e;
      if (e.sw) heldSw[e.sw] = e;
    }
  }
  // Propagate heldLight to subordinate steam puffs & coalesced bumper flashes from the same contact so held trains emit zero extra puffs and keep steady bumper caps.
  for (let i = start; i < effects.length; i++) {
    const e = effects[i];
    const owner = (e.cause && heldCause[e.cause]) || (e.sw && heldSw[e.sw]) || null;
    if (e.k === 'steam') {
      e.until = e.t + (still ? 1 / 3 : 0.18);
      if (!still && owner) { e.heldLight = true; e.until = owner.until; }
    } else if (e.coalesced && e.k === 'flash' && /^bumper/.test(e.name || '') && owner) {
      e.heldLight = true; e.until = owner.until;
    }
  }
}

// the piece for a multiball: the wizard mode has its own
const mbScene = (kind) => (kind === 'valley' ? 'wizard' : 'multiball');
// what the music and ambience follow: pure sceneMix() keeps title & results calm and applies destination state before opening bars (W4-S5-01).
function applyAudioMix(target = null) {
  const mix = sceneMix({
    demo, scene: G ? G.scene : null, target, f: G ? G.f : null, mode: G ? G.mode : null, mb: G ? G.mb : null, t: G ? G.t : 0,
    mbRestartUntil: G && G.ball && G.ball.mbRestart ? G.ball.mbRestart.until : null,
    modeLeft: G && G.mode ? modeLeft(G) : null,
    surgeSecs: DERBY.surgeSecs,
    derbySurging: !!(G && G.mode && derbySurging(G.mode, G.t)),
  });
  musicIntensity(mix.intensity);
  ambienceParam('steam', mix.steam);
  ambienceParam('crowd', mix.crowd);
  ambienceParam('raid2', mix.raid2);
}

// ------------------------------------------------------------------------------------------------- records and goals
// W2-S4-05: a goal reached in play is saved at once, but its toast, cue and spoken line wait for the ball to be over: no ball loose on the
// table (the bonus count, a ball waiting in the shooter lane, game over) and no dialog open (a toast a dialog interrupts shows again after
// it). On a phone in portrait it is a line under the display, or under the first-game tip while one shows. The game-over card lists the
// game's goals, so a toast still waiting then is dropped. On a desktop and a phone in landscape the toast lives in the side column, off the table (dockToast).
const TOAST_SEC = 3.4, TOAST_ENTER = 0.18, TOAST_EXIT = 0.14;
const toastQ = [], toastRem = new Map(), toastPub = new Set();
let toastLeft = 0, toastEnterLeft = 0, toastExitLeft = 0, toastPhase = 'idle', toastNow = null;
const toastEl = $('#toast');
// W4-P-N04: live release, staged automatic feed, multiball, or any moving/field/held ball immediately ends the safe window.
const ballOver = () => demo || G.scene !== 'game' || (!G.mb && !activeAutoPull && !(G.w.plunger.vel > 0) && (!G.w.balls.length || (!G.ball.fed && G.w.balls.every((b) => !b.held && b.layer === LAYER.FIELD && b.x > 480 && b.y < 150 && Math.abs(b.vy || 0) < 40))));
const toastHeld = () => paused || !!screens.current || !!screens.sharing || !ballOver();
const toastDuration = () => (window.__game && window.__game.toastHoldSec != null ? window.__game.toastHoldSec : TOAST_SEC);
function hideToastNow() {
  toastLeft = 0; toastEnterLeft = 0; toastExitLeft = 0; toastNow = null; toastPhase = 'idle';
  toastEl.classList.remove('entering', 'exiting');
  toastEl.hidden = true;
}
function withdrawToast() {
  if (!toastNow) return;
  const id = toastNow;
  if (toastPhase !== 'exit' && toastLeft > 0) {
    toastRem.set(id, toastLeft);
    if (!toastQ.includes(id)) toastQ.unshift(id);
  } else {
    toastRem.delete(id); toastPub.delete(id);
  }
  hideToastNow();
}
function pumpToast() {
  if (toastNow) { toastRem.delete(toastNow); toastPub.delete(toastNow); }
  hideToastNow();
  if (!toastQ.length || toastHeld()) return;   // toastFrame shows it once nothing holds it
  const id = toastNow = toastQ.shift(), g = goalById(id), holdSec = toastDuration();
  toastEl.innerHTML = '<b>Goal reached</b><span></span>'; toastEl.lastChild.textContent = g.name; toastEl.hidden = false;
  if (!reducedMotion()) { void toastEl.offsetWidth; toastEl.classList.add('entering'); toastEnterLeft = TOAST_ENTER; toastPhase = 'enter'; }
  else toastPhase = 'hold';
  // CD-WF5-13 / W4-P-N04: publish achieve cue and #live announcement at most once per goal across interruptions
  if (!toastPub.has(id)) {
    toastPub.add(id);
    sfx('achieve'); announce('Goal reached: ' + g.name + '. ' + g.text);
  }
  const rem = toastRem.get(id);
  toastRem.delete(id);
  toastLeft = rem != null ? Math.min(holdSec, Math.max(0.4, rem)) : holdSec;
}
function toastFrame(dt = 0) {
  if (toastNow && toastHeld()) {
    withdrawToast();   // W4-P-N04 / W5-P-N04: yield immediately on live launch, staged feed, multiball, pause, share, or dialog
    return;
  }
  if (!toastNow && toastQ.length && !toastHeld()) pumpToast();
  if (!toastNow) return;
  if (reducedMotion()) {
    if (toastPhase === 'enter') { toastEnterLeft = 0; toastPhase = 'hold'; toastEl.classList.remove('entering'); }
    else if (toastPhase === 'exit') { pumpToast(); return; }
  }
  if (!document.hidden && dt > 0) {
    if (toastPhase === 'exit') {
      toastExitLeft -= dt;
      if (toastExitLeft <= 0) { pumpToast(); if (!toastNow) return; }
    } else {
      if (toastPhase === 'enter') {
        toastEnterLeft -= dt;
        if (toastEnterLeft <= 0) { toastEnterLeft = 0; toastPhase = 'hold'; toastEl.classList.remove('entering'); }
      }
      toastLeft -= dt;
      if (toastLeft <= 0) {
        toastLeft = 0;
        if (reducedMotion()) { pumpToast(); if (!toastNow) return; }
        else {
          toastPhase = 'exit'; toastExitLeft = TOAST_EXIT; toastEnterLeft = 0;
          toastEl.classList.remove('entering'); void toastEl.offsetWidth; toastEl.classList.add('exiting');
        }
      }
    }
  }
}
function dropToasts() { toastQ.length = 0; toastRem.clear(); toastPub.clear(); hideToastNow(); }
// desktop & phone landscape: in the side column off the playfield; portrait: inside #table cleanly below .side (W2-S4-05, W5-S3-02)
function dockToast() {
  const home = touchChip() ? tableEl : $('#side .info');
  if (toastEl.parentNode !== home) home.appendChild(toastEl);
}
const rowStripEl = $('#row-strip');
let rowStripKey = '';
function dockRowStrip() {
  if (!rowStripEl) return;
  const shortLand = window.matchMedia && window.matchMedia('(max-height: 520px) and (min-aspect-ratio: 4 / 5)').matches;
  const home = shortLand ? $('#glass') : tableEl;
  if (home && rowStripEl.parentNode !== home) home.appendChild(rowStripEl);
}
// W5-S3-05 (CD-WF5-12 / CD-WF6-17): keep optional #callout off #table, upper arch, and upper-lane steel by docking in #side on desktop & landscape
function dockCallout() {
  const home = touchChip() ? tableEl : $('#side');
  if (calloutEl && home && calloutEl.parentNode !== home) home.appendChild(calloutEl);
}
function syncRowStrip() {
  if (!rowStripEl) return;
  const st = !demo && view && view.stripState ? view.stripState() : null;
  const items = st ? st.items : [], fl = st ? st.flash : null;
  const key = (!items.length && !fl) ? '' : (st.hint ? 'h:' : 'l:') + items.map((q) => q.i + (q.flash ? '!' : '')).join(',') + '|' + (fl ? fl.house + ':' + fl.opacity.toFixed(2) : '');
  if (key === rowStripKey) return;
  rowStripKey = key;
  if (!key) { rowStripEl.hidden = true; rowStripEl.textContent = ''; return; }
  rowStripEl.textContent = '';
  for (const side of [0, 1]) {
    const bankItems = items.filter((q) => q.side === side);
    const soloFlash = fl && fl.side === side && !bankItems.some((q) => q.i === fl.house) ? fl : null;
    if (!bankItems.length && !soloFlash) continue;
    const grp = document.createElement('span'); grp.className = 'rs-bank'; grp.dataset.side = String(side);
    const mk = document.createElement('span'); mk.className = 'rs-mark'; mk.textContent = side === 0 ? '◀' : '▶';
    grp.appendChild(mk);
    for (const q of bankItems) {
      const sp = document.createElement('span');
      sp.className = 'rs-tag' + (q.flash ? ' is-flash' : st.hint ? ' is-hint' : '');
      sp.dataset.house = String(q.i);
      if (q.flash) sp.dataset.flash = '1';
      sp.textContent = q.name;
      grp.appendChild(sp);
    }
    if (soloFlash) {
      const sp = document.createElement('span');
      sp.className = 'rs-tag is-flash';
      sp.dataset.house = String(soloFlash.house);
      sp.dataset.flash = '1';
      sp.style.opacity = String(soloFlash.opacity);
      sp.textContent = soloFlash.name;
      grp.appendChild(sp);
    }
    rowStripEl.appendChild(grp);
  }
  rowStripEl.hidden = false;
}
function earn(ids) {
  const st = storageFailed() ? app.stats : loadStats(), when = todayKey(), added = [];
  for (const id of ids) {
    if (st.earned[id]) continue;
    st.earned[id] = when;
    (G.earnedNow ||= []).push(id);
    if (!toastQ.includes(id) && toastNow !== id) toastQ.push(id);
    added.push(id);
  }
  app.stats = st;
  if (added.length) saveStats(st);
  if (added.length && !toastNow) pumpToast();
}
// goals the game in progress has just earned (the totals so far are the saved ones plus this game's tally); not in practice
function checkGoals() {
  if (demo || G.scene === 'over' || G.settings.practice) return;
  const L = gameTally(G), ids = newlyEarned(app.stats.earned, addTally(app.stats, L), L, { difficulty: G.difficulty, streak: 0, daily: !!G.daily, finished: false });
  if (ids.length) earn(ids);
}
// W1-S3-14 / W6-S6-02: a finished game goes on the books under a stable finish runId and cross-tab lock
// (with lockless staging reconciliation when browser locking is unavailable), so concurrent tabs keep the
// higher best, count distinct plays once, award one-time goals once, and allow retry after storage failure.
function buildFinishResult(snap, out) {
  if (!out) return null;
  if (!out.saved) {
    return {
      score: snap.score, matched: snap.matched, diff: snap.diff,
      newBest: false, best: out.best, rank: out.rank, rankUp: false,
      daily: null, earned: [], bestWins: out.bestWins, bestWinsNew: false,
      saved: false, runId: snap.runId,
    };
  }
  const earned = out.duplicate ? [] : [...new Set([...(snap.earnedNow || []), ...(out.added || [])])];
  return {
    score: snap.score, matched: snap.matched, diff: snap.diff,
    newBest: !out.duplicate && out.prevBest > 0 && snap.score > out.prevBest,
    best: out.best, rank: out.rank,
    rankUp: !out.duplicate && out.rank.i > out.before.i,
    daily: out.daily, earned,
    bestWins: out.bestWins,
    bestWinsNew: !out.duplicate && snap.bestWins > out.prevWins,
    saved: true, runId: snap.runId,
  };
}
function recordGame(snap) {
  const exec = (deferCleanup) => {
    const out = commitFinish(snap, { deferCleanup });
    if (deferCleanup) Promise.resolve().then(() => reconcileFinishes());
    if (out && out.saved) app.stats = out.stats || loadStats();
    return buildFinishResult(snap, out);
  };
  return trackPending(saveLock('record', () => exec(false), () => exec(true)));
}

// what the game just played did, for the game-over card (S4-04)
const didOf = () => { const f = G.f; return { wins: f.modeWins.reduce((a, b) => a + b, 0), rows: f.rowsDone, tower: f.towerLevel, skill: G.player.skillShots, jackpots: f.jackpots || 0, valley: f.mbs[2] || 0, extra: G.player.eb || 0, boils: f.boils || 0 }; };

// W2-S4-04: forward-looking next-run hook for Game Over (upcoming rotating mode per CD-WF0-07 + closest soft-funnel near-miss)
function nextRunOf() {
  const f = G.f, p = G.player, isDaily = !!G.daily;
  const modeIndex = isDaily ? dailySeed(todayKey()) % MODES.length : ((app.stats.started || 0) % MODES.length + MODES.length) % MODES.length;
  const wins = f.modesWon.reduce((a, b) => a + b, 0);
  const baths = f.row.reduce((a, b) => a + (b ? 1 : 0), 0);
  const locks = Math.min(3, f.locks || 0);
  const fifth = !f.ebLit && (p.eb || 0) < EB_CAP ? Math.min(299, f.fifth || 0) : 0;
  const funnels = [];
  if (f.wizardLit) funnels.push({ frac: 1, text: 'Valley of the Vapors was lit at the Vapors' });
  else if (wins > 0 && wins < LADDER.wizardWins) funnels.push({ frac: wins / LADDER.wizardWins, text: `${wins}/${LADDER.wizardWins} modes (${LADDER.wizardWins - wins} shy of Valley of the Vapors)` });
  if (f.grandSoakLit) funnels.push({ frac: 1, text: 'Grand Soak was lit at the Vapors' });
  else if (baths > 0 && baths < 8) funnels.push({ frac: baths / 8, text: `${baths}/8 bathhouses (${8 - baths} shy of Grand Soak)` });
  if (locks > 0 && locks < 3) funnels.push({ frac: locks / 3, text: `${locks}/3 locks (${3 - locks} shy of Arlington Multiball)` });
  if (fifth >= 100) funnels.push({ frac: fifth / 300, text: `${fifth}/300 spins toward Fifth Season` });
  funnels.sort((a, b) => b.frac - a.frac);
  return { modeIndex, isDaily, nearMiss: funnels[0] ? funnels[0].text : '' };
}

function gameOverFlow(c) {
  disarmBackGuard();   // a finished game has nothing left to lose, so Back leaves at once
  releaseBoundary();
  const did = didOf();
  const next = nextRunOf();
  // W5-S1-01: clear stale non-Game-Over DMD callouts immediately on G.scene = 'over'
  dmd.queue = dmd.queue.filter((q) => q.text === 'GAME OVER');
  if (dmd.cur && dmd.cur.text !== 'GAME OVER') dmd.cur = null;
  applyAudioMix('results'); startMusic('results');
  // W6-S6-04 / W1-S3-14: freeze one finish identity before local records, initials, and optional sharing
  const p = G.settings.practice ? null : (G.finish ||= finishRecord(c.score, c.difficulty, c.balls, G.daily || null));
  const finished = p ? Object.freeze({ score: p.score, difficulty: p.difficulty, balls: p.balls, daily: p.daily, runId: p.runId }) : null;
  const entered = !!(p && qualifies(p.score, loadScores(p.balls, p.difficulty)));
  const snap = p ? {
    runId: p.runId, t: Date.now(), today: todayKey(), dealt: G.daily || null,
    score: p.score, diff: p.difficulty, matched: !!c.won,
    tally: gameTally(G), bestWins: bestWinsOf(G.f), earnedNow: [...(G.earnedNow || [])],
  } : null;
  const run = G;
  let res = null, recording = !!snap, storing = !!entered, requested = false;
  if (c.won) sfx('celebrateTag');
  const delay = window.__game.overDelay ?? (TEST ? 50 : 2600);
  const open = () => {
    if (overShow !== open) return;
    if (recording || storing) { requested = true; return; }
    cancelOver();
    dropToasts();   // the card lists every goal the game earned
    // a practice game (an endless ball save) is not ranked: no entry on the table, and the game-over card says so
    if (entered) {
      enterScore(p, 'over', res, did, next, c.match);
    } else screens.over(c.score, c.match, c.won, res, G.settings.practice, did, next, finished);
  };
  overShow = open;
  overReadyAt = now() + Math.min(delay, 650) / 1000;
  overTimer = setTimeout(open, delay);
  const settleOpen = () => { if (requested && !recording && !storing) open(); };
  if (snap) {
    const withRetry = (r) => {
      if (r && !r.saved) r.retry = () => recordGame(snap).then(withRetry);
      return r;
    };
    recordGame(snap).then((r) => {
      res = withRetry(r);
      if (G === run) G.recorded = res;
      if (res && res.saved) {
        if (!c.won && res.newBest && G === run) sfx('celebrateTag');
        if (G === run && !screens.current && res.earned.length) {
          for (const id of res.earned) if (!(G.earnedNow && G.earnedNow.includes(id)) && !toastQ.includes(id) && toastNow !== id && !toastPub.has(id)) toastQ.push(id);
          if (!toastNow) pumpToast();
        }
        if (G !== run && screens.current === 'title') screens.title();
        else if (G !== run && screens.current === 'records') screens.records();
      }
      recording = false;
      settleOpen();
    });
  }
  if (entered) {
    // A timer or a skip can beat another tab's lock. Only offer initials
    // after securing this result or learning that it needs a warning.
    overEntry = p;
    const settled = saved => {
      if (overEntry !== p) return;
      if (!saved) p.unsaved = true;
      storing = false;
      settleOpen();
    };
    trackPending(saveLock('pending', () => {
      if (overEntry === p) settled(savePending(p.score, p.difficulty, p.balls, p));
    }, () => settled(false)));
  }
}

// W6-S6-04: a High Score whose initials were never entered (the page was reloaded or closed at the game-over card or the entry) is offered again on the next visit
function pendingUnavailable() {
  showSaveNotice('Could not update saved initials. Reload to try again.');
}
function offerPending() {
  saveLock('pending', () => {
    const p = recoverPending();
    if (p && screens.current === 'title') enterScore(p, 'title');
  }, () => { if (store.get('pending', null)) pendingUnavailable(); });
}
function enterScore(p, back, res, did, next, match) {
  if (p.unsaved) hideSaveNotice();
  let active;
  const shareable = !p.legacy ? Object.freeze({ score: p.score, difficulty: p.difficulty, balls: p.balls, daily: p.daily, runId: p.runId }) : null;
  screens.entry(p.score, (ini, retry) => {
    const submit = locked => {
      if (!active.isConnected) return;
      const i = ini === null ? -1 : locked ? commitPending(p, ini) : -2;
      if (i === -2) { hideSaveNotice(); retry(); return; }
      if (ini === null && !p.unsaved && (!locked || !clearPending(p))) pendingUnavailable();
      overEntry = null;
      screens.scores(back, i, p.balls, p.difficulty, did, next, match, shareable);
    };
    saveLock('pending', () => submit(true), () => submit(false));
  }, res, did, p.unsaved, shareable);
  active = $('#b-ok');
}

let renderFails = 0, errorsLogged = 0;
function fatal(msg) {
  const b = $('#boot-error'); b.hidden = false; b.textContent = msg + ' ';
  const r = document.createElement('button'); r.type = 'button'; r.className = 'btn'; r.textContent = 'Reload';
  r.addEventListener('click', () => location.reload());
  b.appendChild(r);
}
// W6-S6-02: non-blocking notice when store.set() fails (e.g. QuotaExceededError), plus cross-tab storage synchronization
const saveNoticeEl = $('#save-notice'), saveNoticeText = $('#save-notice-text'), saveNoticeClose = $('#save-notice-close');
let saveNoticeDismissed = false, knownNewer = newerSave();
function showSaveNotice(msg) {
  if (!saveNoticeEl || saveNoticeDismissed) return;
  const wasHidden = saveNoticeEl.hidden;
  saveNoticeText.textContent = msg;
  saveNoticeEl.hidden = false;
  if (wasHidden) announce(msg, 'prio');
}
function hideSaveNotice() {
  saveNoticeDismissed = false;
  if (saveNoticeEl) { saveNoticeEl.hidden = true; saveNoticeText.textContent = ''; }
}
if (saveNoticeClose) saveNoticeClose.addEventListener('click', () => {
  saveNoticeDismissed = true;
  saveNoticeEl.hidden = true;
  if (!screens.current && !paused) tableEl.focus({ preventScroll: true });
});
onSaveFailure((key) => {
  if (!key) { hideSaveNotice(); return; }
  showSaveNotice('Could not save progress: browser storage is full or unavailable. This visit stays in memory.');
});
window.addEventListener('storage', (e) => {
  if (!isSaveKey(e.key)) return;
  const nowNewer = refreshNewer();
  const becameNewer = !knownNewer && nowNewer;
  knownNewer = nowNewer;
  const reconciled = !nowNewer && (e.key === null || e.key === 'hsg-pinball:daily' || e.key === 'hsg-pinball:stats' || isFinKey(e.key)) ? reconcileFinishes() : false;
  if (isFinKey(e.key) && !reconciled) return;
  if (e.key === null || e.key === 'hsg-pinball:stats' || reconciled) app.stats = loadStats();
  if (e.key === null || e.key === 'hsg-pinball:settings') {
    const prev = app.settings;
    app.settings = loadSettings();
    syncSettingsEffects(prev);
  }
  if (!demo && G && !G.settings.practice && (e.key === null || e.key === 'hsg-pinball:scores' || e.key === 'hsg-pinball:scores5' || e.key === 'hsg-pinball:stats' || reconciled)) {
    refreshBeat();
  }
  if (screens.current === 'title') screens.title();
  else if (screens.current === 'records' && (e.key === null || e.key === 'hsg-pinball:stats' || e.key === 'hsg-pinball:daily' || e.key === 'hsg-pinball:resume' || reconciled)) screens.records();
  else if (becameNewer && screens.current === 'settings') screens.settings(paused ? 'pause' : 'title');
});
const logOnce = (what, e) => { if (errorsLogged++ === 0) console.error('Spa City Pinball: ' + what, e); };
window.addEventListener('error', (e) => logOnce('uncaught error', e.error || e.message));
window.addEventListener('unhandledrejection', (e) => logOnce('unhandled rejection', e.reason));

const live = $('#live');
// W5-S5-05: prioritized screen-reader queue. Routine callouts (dmd prio <= 1) collapse to latest-wins;
// priority lifecycle/major events (serve, bonus, over, warning, tilt, UI confirms) jump ahead of routine
// items; start/pause/quit/tilt flush stale queued lines and cancel pending timers immediately.
function syncLane(letter) {
  const current = text => text.replace(/^BALL 1 · LANE [SPA]/, 'BALL 1 · LANE ' + letter);
  const sync = item => { if (item && item.text) item.text = current(item.text); };
  sync(dmd.cur); dmd.queue.forEach(sync); liveQ.forEach(sync);
  const spoken = current(live.textContent);
  if (spoken !== live.textContent) live.textContent = spoken;
}
const liveQ = []; let liveTimer = 0, liveCurTag = null;
function clearLive(clearText = false) {
  clearTimeout(liveTimer); liveTimer = 0; liveQ.length = 0;
  if (clearText) { liveCurTag = null; live.textContent = ''; }
}
function announce(text, kind = 'prio', tag = null) {
  if (!text || (tag && !isLiveTagValid(tag))) return;
  if (kind === 'flush') {
    clearLive(false);
    liveCurTag = tag || null;
    if (live.textContent === text) live.textContent = '';
    live.textContent = text;
    liveTimer = setTimeout(pumpLive, 900);
    return;
  }
  const entry = tag ? { text, kind, tag } : { text, kind };
  if (kind === 'routine') {
    const idx = liveQ.findIndex((q) => q.kind === 'routine');
    if (idx >= 0) { liveQ[idx].text = text; liveQ[idx].tag = tag; }
    else liveQ.push(entry);
  } else if (kind === 'urgent') {
    for (let i = liveQ.length - 1; i >= 0; i--) if (liveQ[i].kind === 'routine') liveQ.splice(i, 1);
    const at = liveQ.findIndex((q) => q.kind !== 'urgent');
    if (at >= 0) liveQ.splice(at, 0, entry);
    else liveQ.push(entry);
  } else {
    const at = liveQ.findIndex((q) => q.kind === 'routine');
    if (at >= 0) liveQ.splice(at, 0, entry);
    else liveQ.push(entry);
    if (liveQ.length > 6) liveQ.shift();
  }
  if (!liveTimer) pumpLive();
}
function pumpLive() {
  while (liveQ.length && !isLiveTagValid(liveQ[0].tag)) liveQ.shift();
  if (!liveQ.length) {
    liveTimer = 0;
    if (liveCurTag && !isLiveTagValid(liveCurTag)) { liveCurTag = null; live.textContent = ''; }
    return;
  }
  const next = liveQ.shift();
  liveCurTag = next.tag || null;
  if (live.textContent === next.text) live.textContent = '';
  live.textContent = next.text;
  liveTimer = setTimeout(pumpLive, 900);
}

// ------------------------------------------------------------------------------------------------- DMD base screen
function dmdBase(d) {
  if (demo) {
    const k = Math.floor(now() / 4) % (ATTRACT_FACTS.length + 2);
    if (k === 0) { d.center('SPA CITY', 2, 2, 3); d.center('PRESS START', 22, 1, d.still || Math.floor(now() * 2) % 2 ? 3 : 2); return; }
    if (k === 1) { const s = loadScores(app.scoresBalls(), app.scoresDiff())[0]; d.center('HIGH SCORE', 3, 1, 2); d.center(s.initials + ' ' + fmt(s.score), 14, 1, 3); return; }
    const lines = DMD.wrap(FACTS[ATTRACT_FACTS[k - 2]].text, 21);
    lines.forEach((l, i) => d.center(l, 16 - lines.length * 4 + i * 9, 1, 3));
    return;
  }
  if (G.scene === 'bonus' && G.bonus) {
    const b = G.bonus, age = G.t - b.t0;
    const idx = Math.min(b.parts.length, Math.floor(age / BONUS_STEP));
    if (b.tilted) { d.center('TILT', 4, 2, 3); d.center('NO BONUS', 22, 1, 2); return; }
    if (idx < b.parts.length) { d.center(b.parts[idx][0], 4, 1, 2); d.center(fmt(b.parts[idx][1]), 15, 2, 3); }
    else { d.center('BONUS ' + b.x + 'X', 3, 1, 2); d.center(fmt(b.total), 15, 2, 3); }
    return;
  }
  const s = fmt(G.player.score);
  // W1-S3-01: the Valley of the Vapors and Derby Day have a screen of their own between callouts, so the stakes are always in view
  if (G.mb && G.mb.kind === 'valley' && !G.mb.cooldown) return valleyScreen(d, s);
  if (G.mode && G.mode.id === 'derby' && G.mode.paused == null && G.t >= G.mode.t0) return derbyScreen(d, s);
  if (G.mode && G.mode.id === 'tub' && G.mode.paused == null && G.t >= G.mode.t0) return tubScreen(d, s);
  if (G.mode && G.mode.id === 'coaster' && G.mode.paused == null && G.t >= G.mode.t0) return coasterScreen(d, s);
  d.center(s, 3, s.length <= 10 ? 2 : 1, 3);
  d.center(statusLine(), 23, 1, 2);
}
// the Valley: the score, the clock and multiplier, and the shots toward the collect (VAPORS! once it is lit) with the pot it pays
function valleyScreen(d, s) {
  const mb = G.mb, armed = valleyCollectArmed(G), pot = 'POT ' + fmt(mb.total), eff = Math.min(WIZARD.maxMult, mb.mult * (isBoiling(G) ? 2 : 1));
  const tag = mb.superCollect ? 'SUPER! ' : armed ? 'VAPORS! ' : mb.shots + '/6 · ';
  d.center(s, 0, 1, 3);
  d.center('VALLEY ' + Math.max(0, Math.ceil(mb.end - G.t)) + 'S · ' + eff + 'X', 11, 1, 3);
  const last = tag + pot;
  d.center(last.length <= 21 ? last : (mb.superCollect ? 'SUPER! ' : armed ? 'VAPORS! ' : '') + fmt(mb.total), 22, 1, armed ? 3 : 2);
}
// Derby Day: the score and your place on top, the four horses on their track, and the mode line under them. A rival in its surge runs
// bright with a trail behind it; nothing blinks
function derbyScreen(d, s) {
  const m = G.mode, h = m.data.horses, rank = PLACES[derbyPlace(m)];
  d.text(s, 0, 0, 1, 3);
  d.text(rank, 128 - (rank.length * 6 - 1), 0, 1, 3);
  for (let k = 0; k < 4; k++) {
    const y = 8 + k * 4, x = 2 + Math.round((Math.min(100, h[k]) / 100) * 118);
    for (let q = 2; q < 122; q += 4) d.px(q, y + 1, 1);
    const surging = k > 0 && derbySurging(m, G.t, k - 1);
    if (surging) for (let q = 1; q <= 4; q++) d.px(x - 1 - q, y + (q % 2), 1);
    d.rect(x - (k ? 1 : 2), y, k ? 3 : 4, 2, k === 0 || surging ? 3 : 2, true);
  }
  for (let y = 7; y < 22; y += 2) d.px(124, y, 2);   // the finish line
  d.center(statusLine(), 23, 1, 2);
}
// Tub Race (W1-S5-01): Central Avenue alternating left/right leg track and next-side cue (static under reduced motion)
function tubScreen(d, s) {
  const m = G.mode, side = m.data.want === 'L' ? 'LEFT' : m.data.want === 'R' ? 'RIGHT' : 'L / R';
  d.text(s, 0, 0, 1, 3);
  d.text(side, 128 - (side.length * 6 - 1), 0, 1, 3);
  const n = Math.max(1, m.need);
  for (let q = 6; q <= 122; q += 4) d.px(q, 14, 1);
  for (let k = 0; k < n; k++) {
    const x = Math.round(10 + ((k + 0.5) / n) * 108), y = k % 2 ? 16 : 10, done = k < m.progress, cur = k === m.progress;
    d.rect(x - 3, y, 6, 3, done || cur ? 3 : 1, done);
  }
  d.center(statusLine(), 23, 1, 2);
}
// Coaster Hill (W1-S5-01): rolling Whittington hill profile with coaster car progress and bonus ramp-drop cue
function coasterScreen(d, s) {
  const m = G.mode, tag = 'RAMP=DROP';
  d.text(s, 0, 0, 1, 3);
  d.text(tag, 128 - (tag.length * 6 - 1), 0, 1, 2);
  for (let x = 4; x <= 123; x += 2) {
    const y = Math.round(14 + Math.sin((x / 120) * Math.PI * 3) * 4);
    d.px(x, y, 1);
  }
  const u = Math.min(1, m.progress / Math.max(1, m.need)), cx = Math.round(8 + u * 112), cy = Math.round(14 + Math.sin((cx / 120) * Math.PI * 3) * 4) - 2;
  d.rect(cx - 3, cy, 6, 3, 3, true);
  d.center(statusLine(), 23, 1, 2);
}
// the bottom line of the display between callouts: the ball, the mode and its clock, the multiball or the skill shot, and on the
// plain ball line every other 3 s either an actionable Hot Springs goal (before the player sets a personal score, W1-S1-13) or the next score to pass (S3-13)
// W1-S2-02: a mode and a multiball at once take turns on the line, 2 s each, so neither is hidden (a paused mode waits behind the wizard)
const MB_LINE = { arlington: 'ARLINGTON MULTIBALL', soak: 'GRAND SOAK', valley: 'VALLEY OF THE VAPORS' }, BOTH_SECS = 2;
function statusLine() {
  const p = G.player;
  let line = 'BALL ' + p.ball + (p.extraBalls ? ' · EB' : '');
  const modeLine = G.mode ? modeStatus(G.mode) : '';
  const mr = multiballRescueActive(G) ? G.ball.mbRestart : null;
  const mbLine = G.mb ? mbStatus(G.mb) : mr ? 'RESTART ARL/VAP ' + Math.max(1, Math.ceil(mr.until - G.t)) + 's' : '';
  if (modeLine && mbLine) line = Math.floor(now() / BOTH_SECS) % 2 ? mbLine : modeLine;
  else if (modeLine || mbLine) line = modeLine || mbLine;
  else if (G.ball.inLane) line = 'SKILL SHOT: LANE ' + 'SPA'[G.ball.skillLane];
  else if (beat.length && Math.floor(now() / 3) % 2) line = (personalBeat ? beatLine(p.score) : hotSpringsCue()) || line;
  return line;
}
// W1-S1-13: actionable Hot Springs progression cues preferred on the idle DMD bar until the player sets a personal score (<= 21 chars each)
function hotSpringsCues() {
  const f = G.f;
  if (G.player.tilted) return [];
  if (f.wizardLit) return ['VALLEY AT THE VAPORS'];
  if (f.grandSoakLit) return ['GRAND SOAK AT VAPORS'];
  if (f.ebLit) return ['EXTRA BALL AT VAPORS'];
  const out = ['SHOOT VAPORS: ' + MODES[nextModeIndex(f)].short];
  if (f.locksLit > 0) out.push('LOCK ' + (f.locks + 1) + ' AT ARLINGTON');
  else if (f.locks < 3) {
    const need = Math.max(1, rampsForLock(f) - (f.lockRamps || 0));
    out.push(need + (need === 1 ? ' RAMP TO LOCK' : ' RAMPS TO LOCK'));
  }
  const bathsLeft = f.row.filter((v) => !v).length;
  if (bathsLeft > 0 && bathsLeft <= 2) out.push(bathsLeft + (bathsLeft === 1 ? ' BATH TO GRAND SOAK' : ' BATHS TO GRAND SOAK'));
  return out;
}
function hotSpringsCue() {
  const cues = hotSpringsCues();
  if (!cues.length) return '';
  const i = Math.floor(now() / 6);
  return cues[((i % cues.length) + cues.length) % cues.length];
}
// W1-S3-01: what a running mode and multiball are worth now, not only their names: the Raid's hurry-up value as it falls, the Derby
// place, the Valley's clock, multiplier and shots, the Arlington jackpot's state and the houses left in Grand Soak (21 characters at most)
const hurry = (m) => fmt(Math.round(m.data.value / 1000) * 1000);
// the Derby's race place: 0 for first, by the rivals ahead of the player's horse (the display's 1ST-4TH; W6-S2-05: the side line's 1st-4th)
const PLACES = ['1ST', '2ND', '3RD', '4TH'], derbyPlace = (m) => m.data.horses.slice(1).filter((x) => x > m.data.horses[0]).length;
function modeStatus(m) {
  if (m.paused != null) return m.id.toUpperCase() + ' PAUSED · ' + (m.progress | 0) + '/' + m.need;
  const left = Math.ceil(modeLeft(G)) + 's';
  if (m.id === 'raid' && m.phase === 2) return 'HURRY UP ' + hurry(m);
  if (m.id === 'derby') return 'DERBY ' + left + ' · ' + (m.progress | 0) + '% · ' + PLACES[derbyPlace(m)];
  return m.id.toUpperCase() + ' ' + left + ' · ' + (m.progress | 0) + '/' + m.need;
}
function mbStatus(mb) {
  if (mb.cooldown) return 'THE VAPORS CLEAR';
  if (mb.kind === 'valley') { const eff = Math.min(WIZARD.maxMult, mb.mult * (isBoiling(G) ? 2 : 1)); return 'VALLEY ' + Math.max(0, Math.ceil(mb.end - G.t)) + 's · ' + (mb.superCollect ? 'SUPER!' : valleyCollectArmed(G) ? 'VAPORS!' : eff + 'X · ' + mb.shots + '/6'); }
  if (mb.kind === 'arlington') return mb.jackpotLit ? 'RAMP JP LIT' : 'JP VIA ORBIT/RESERVE';
  if (mb.kind === 'soak') return mb.superLit ? 'SUPER AT VAPORS' : 'GRAND SOAK ' + mb.hit.filter(Boolean).length + '/8';
  return MB_LINE[mb.kind];
}
// the side line's words for the same (W5-S1-04 / W2-S5-04: desktop surfaces Arlington jackpot readiness and stacked mode+MB state; portrait stays compact)
function mbWords(mb, short) {
  if (mb.cooldown) return 'The Vapors Clear';
  if (mb.kind === 'valley') { const compact = short || !!G.mode, eff = Math.min(WIZARD.maxMult, mb.mult * (isBoiling(G) ? 2 : 1)); return (compact ? 'Valley ' : 'Valley of the Vapors · ') + Math.max(0, Math.ceil(mb.end - G.t)) + 's · ' + eff + 'x · ' + (mb.superCollect ? 'Super Vapors!' : valleyCollectArmed(G) ? 'Vapors!' : mb.shots + '/6') + (!compact && mb.total ? ' · pot ' + fmt(mb.total) : ''); }
  if (short) {
    if (G.mode) return MB_SHORT[mb.kind];
    if (mb.kind === 'soak') return 'Grand Soak Multiball · ' + (mb.superLit ? 'super at the Vapors' : mb.hit.filter(Boolean).length + '/8');
    if (mb.kind === 'arlington') return 'Arlington Multiball · ' + (mb.jackpotLit ? 'Ramp JP lit' : 'JP via Orbit/Reserve');
    return MB_SHORT[mb.kind] || '';
  }
  if (mb.kind === 'soak') return (G.mode ? 'Grand Soak' : 'Grand Soak Multiball') + ' · ' + (mb.superLit ? 'super at the Vapors' : mb.hit.filter(Boolean).length + '/8');
  if (mb.kind === 'arlington') return (G.mode ? 'Arlington' : 'Arlington Multiball') + ' · ' + (mb.jackpotLit ? 'Ramp JP lit' : 'JP via Orbit/Reserve');
  return MB_SHORT[mb.kind] || '';
}
// the status line on a phone in portrait (W5-S3-01): the ball save first, then the mode and its clock and the multiball; with neither, the wins and tower, and what the Vapors serves next.
// W6-S2-04: while the save runs, the tower count makes way for what the Vapors serves next (it comes back when the save ends).
// W6-S1-04: in the climax (the Valley, or a multiball over a paused mode) the save comes after the climax's clock, multiplier and shots.
const MB_SHORT = { arlington: 'Arlington', soak: 'Grand Soak', valley: 'Valley' };
function statusPill(save, running, ladder, climax = false, winsOnly = ladder) {
  const f = G.f, on = running ? [running] : [];   // running: the mode and the multiball (W1-S2-02: both when both run)
  if (!on.length) on.push((save ? winsOnly : ladder) + ' · Next ' + (f.wizardLit ? MB_SHORT.valley : f.grandSoakLit ? MB_SHORT.soak : f.ebLit ? 'Extra Ball' : modeShort(nextModeIndex(f))));
  return (climax && running ? [...on, save] : [save, ...on]).filter(Boolean).join(' · ');
}
// the next score on the table above this one, or NEW BEST once the top is passed (S3-13)
function beatLine(score) {
  if (score > beat[0].score) return 'NEW BEST';
  const up = beat.filter((r) => r.score > score).pop();
  return up ? 'TO BEAT ' + fmt(up.score) : '';
}

// ------------------------------------------------------------------------------------------------- loop
function capturePrev() {
  for (const b of G.w.balls) prev.set(b.id, [b.x, b.y, b.z]);
  prev.set('fl', G.w.flippers.map((f) => f.angle));
  prev.set('pl', G.w.plunger.pull);
}
function syncAsyncPlunge() {
  const pl = G.w.plunger;
  if (!pl.holding && pl.vel > 0) {
    clearPlungeOwner();
    setCharge(0, false, null);
    prev.set('pl', pl.pull);
    for (const b of G.w.balls) if (!b.held && b.layer === LAYER.FIELD && b.x >= pl.x0 - 2 && b.x <= pl.x1 + 2) prev.set(b.id, [b.x, b.y, b.z]);
    activeAutoPull = null;
    pruneLive();
    toastFrame(0);
  }
}
function stepOneTick() {
  const pl = G.w.plunger, preHolding = pl.holding, preVel = pl.vel;
  frozenAlpha = null;
  const prePose = activeAutoPull ? autoPullPose(pl, G.w.balls, activeAutoPull, G.t, reducedMotion()) : null;
  capturePrev();
  if (bot) bot();
  tick(G);
  if (!preHolding && preVel === 0 && pl.vel > 0) {
    // W3-P-N03: autoPlunge fires in timers at the end of tick(G) (before next tick's step); anchor prev to autoPull peak (or pl.pull) for 0 mm handoff
    const fromPull = prePose ? prePose.pull : pl.pull;
    const fromY = pl.y - fromPull + BALL_R;
    prev.set('pl', fromPull);
    for (const b of G.w.balls) {
      if (!b.held && b.layer === LAYER.FIELD && b.x >= pl.x0 - 2 && b.x <= pl.x1 + 2 && Math.abs(b.y - (pl.y - pl.pull + BALL_R)) < 4) {
        prev.set(b.id, [b.x, fromY, b.z]);
      }
    }
    activeAutoPull = null;
  }
  const pf = prev.get('fl'), oldFa = prev.get('fa');
  prev.set('fa', G.w.flippers.map((f, i) => (pf && Math.abs(f.angle - pf[i]) > 1e-6 ? 1 : Math.max(0, (oldFa ? oldFa[i] : 0) - 0.2))));
  routeCues();
}
function interpolated(alpha) {
  const pf = prev.get('fl'), fa = prev.get('fa'), pl = G.w.plunger, pp = prev.get('pl');
  const plPull = pp != null && (pl.holding || pl.vel > 0 || pl.pull > 0 || pp > 0) ? pp + (pl.pull - pp) * alpha : pl.pull;
  const flippers = G.w.flippers.map((f, i) => ({ ...f, angle: flipperDrawAngle(f, pf ? pf[i] : null, alpha) }));
  const drawAngles = flippers.map((f) => f.angle);
  return {
    plungerPull: Math.max(0, Math.min(pl.maxPull, plPull)),
    balls: G.w.balls.filter((b) => !(b.held && b.held.drained)).map((b) => {
      const q = prev.get(b.id) || [b.x, b.y, b.z];
      let x = q[0] + (b.x - q[0]) * alpha, y = q[1] + (b.y - q[1]) * alpha;
      if (!b.held && b.layer === LAYER.FIELD) [x, y] = resolveFlipperBall(G.w, x, y, b, q, pf, drawAngles, alpha, fa);
      return { id: b.id, x, y, z: q[2] + (b.z - q[2]) * alpha, layer: b.layer, roll: b.roll, vx: b.vx, vy: b.vy, held: !!b.held };
    }),
    flippers,
  };
}

function frame(ts) {
  requestAnimationFrame(frame);
  frameNo++;
  let rawDt, dt;
  if (readyWake) {
    readyWake = false;
    rawDt = Math.max(0, (ts - unfrozeAt) / 1000);
    dt = Math.min(MAX_DT, Math.max(TICK, rawDt));
  } else {
    rawDt = Math.max(0, (ts - lastNow) / 1000);
    dt = Math.min(MAX_DT, rawDt);
  }
  lastNow = ts;
  // W5-S5-04: poll gamepad after updating lastNow so simTimeFor(ts) lands on substep 0 of this frame (zero +1-frame lag)
  if (!screens.sharing) input.pollPad(ts);
  const resting = demoResting(ts);
  const ready = readyLeft > 0 && !paused;   // W6-S5-03 / W4-S1-06: the resume beat holds play time & table still; its independent countdown starts once READY presents
  const firstReady = ready && readyWait;
  if (firstReady) readyWait = false;
  else if (ready) {
    readyLeft = Math.max(0, readyLeft - dt);
    if (readyLeft < 0.0005) readyLeft = 0;
  }
  const running = !paused && !resting && !ready && !screens.sharing && !(TEST && window.__game.paused);
  if (!playFrozen() && !resting && !ready) playClock += running ? dt : rawDt;   // W4-S1-06: advance play clock in 1:1 lockstep with capped frame dt while live (rawDt while test-paused); stays frozen through Pause, READY, modals, and share portal
  if (running) {
    readyWake = false;
    // W4-S2-03: pause-safe visual relief countdown with smooth 180 ms ease-out; physics & autoLaunch stay at 1.0x (CD-WF4-01)
    if (slowLeft > 0) {
      slowLeft = Math.max(0, slowLeft - dt);
      if (slowLeft <= 0) timeScale = 1;
      else if (slowLeft < SLOW_EASE) { const u = 1 - slowLeft / SLOW_EASE; timeScale = 0.35 + 0.65 * (u * u * (3 - 2 * u)); }
      else timeScale = 0.35;
    }
    acc += dt;
    let n = 0;
    while (acc >= TICK && n < 24) { stepOneTick(); acc -= TICK; n++; }
    if (n >= 24) acc = 0;
  }
  // the ball's rolling, ramp and rail sound follows the fastest ball; on the low tier it is updated every fourth frame
  if (frameNo % (view && view.tier === 'low' ? 4 : 1) === 0) setRoll(G.w.balls, G.T.width, running && !demo && G.scene === 'game');
  const skillBand = G.ball.inLane && G.ball.skillLane >= 0 ? SKILL_LANES[G.ball.skillLane] : null;
  setCharge(G.w.plunger.pull / G.w.plunger.maxPull, running && !demo && !paused && launchReady(G) && G.w.plunger.holding, skillBand);
  if (frameNo % 20 === 0) { applyAudioMix(); if (!demo && G) checkGoals(); }
  coachFrame();
  toastFrame(dt);
  if (!playFrozen()) calloutExitFrame(dt);
  // a resting demo, paused game, or READY hold keeps its picture: draw once on entry (and again after any resize/setting/view swap)
  const frozenView = resting || paused || ready;
  const still = frozenView && restView === view;
  if (frozenView) restView = view; else restView = null;
  const drawAlpha = frozenAlpha != null ? frozenAlpha : Math.min(1, acc / TICK);
  try { render(drawAlpha, still); renderFails = 0; if (firstReady) lastNow = performance.now(); }
  catch (e) {
    // a throw mid-render leaves the HUD half updated: after 5 in a row say so instead of failing silently
    if (++renderFails === 1) console.error('Spa City Pinball: render failed', e);
    if (renderFails === 5) fatal('Spa City Pinball hit an error and the display stopped updating.');
  }
  pokeHandoff();
}

// W5-S5-03 / WF-4: steady litRim brightness mask independent of blink clock t (t=0.5 puts fast/slow peaks at 1.0; calm covers steady states; zero 3 Hz white-rim strobe)
function steadyRimStates(G, lamps, step) {
  if (G.scene !== 'game') return {};
  const a = lampStates(G, lamps, 0.5, false, step), b = lampStates(G, lamps, 0, true, step), out = {};
  for (const l of lamps) out[l.name] = Math.max(a[l.name] || 0, b[l.name] || 0);
  return out;
}

// W5-P-N05 / W5-S4-04: suppress routine serve banners from #callout and enforce the same live-state freshness as DMD.frame
function calloutBanner(c, game = G) {
  if (!c) return null;
  const text = c.text || '';
  if (text === 'SPA CITY' || /^BALL \d+(?: · LANE [SPA])?$/.test(text)) return null;
  if (!isDmdValid(c, game)) return null;
  return c;
}

function render(alpha, still = false) {
  lastAlpha = alpha;
  const t = now();
  const simT = G.t - (1 - alpha) * TICK;
  const reduced = reducedMotion(), step = coachStep(), lampOn = lampStates(G, LAMPS, t, reduced, step);
  const rimOn = app.settings.litRim ? steadyRimStates(G, LAMPS, step) : null;
  const interp = interpolated(alpha);
  // One return clock for the meter, both views, and only the steel that rode
  // this stroke. Never interpolate from below the tip after a cancellation.
  const rod = G.w.plunger;
  if (returningStroke) {
    const c = returningStroke;
    if (c.t == null) c.t = t;   // first presented frame, even across a pause
    const pull = plungerCancelPull(c.from, t - c.t, reduced);
    if (!pull || rod.holding || rod.pull || rod.vel) returningStroke = null;
    else {
      interp.cancelPull = interp.plungerPull = pull;
      const seat = interp.balls.find((b) => b.id === c.ball);
      if (seat && !seat.held && seat.y === rod.y + BALL_R) { seat.y -= pull; seat.seated = true; }
      else c.ball = null;
    }
  }
  // W3-P-N03: resolve one shared presentation pose for an automatic feed before drawing either view
  if (activeAutoPull) {
    if (G.scene !== 'game' || G.player.tilted || returningStroke || rod.holding || rod.pull > 0 || rod.vel > 0 || reduced) {
      activeAutoPull = null;
    } else {
      const ap = autoPullPose(rod, interp.balls, activeAutoPull, simT, reduced);
      if (!ap) activeAutoPull = null;
      else {
        interp.autoPull = ap;
        interp.plungerPull = ap.pull;
        const seat = interp.balls.find((b) => b.id === ap.ball);
        if (seat) { seat.y = ap.ballY; seat.seated = true; }
      }
    }
  }
  toastFrame(0);
  const accents = arbitrateAccents(effects, t, reduced);
  lastAccents = accents;
  if (TEST && !still) drawnSeat = interp.balls.find((b) => b.id === (interp.autoPull ? interp.autoPull.ball : G.ball.serveId));
  if (view && !still) drawn++;
  if (view && !still) view.draw(G, alpha, lampOn, interp, { t, simT, clocked: renderClock != null, effects, accents, demo, reduced, timeScale, highlight: app.settings.ballGlow, rim: app.settings.litRim, rimOn, debug: qs.get('debug') === 'physics' });
  syncRowStrip();
  if (!playFrozen()) while (effects.length && t - effects[0].t > 2 && !(effects[0].k === 'kickPrep' && effects[0].startT != null && G.t - effects[0].startT < (effects[0].dur || 0.16))) effects.shift();
  // Rotate the opening receipt in place without restarting its timer or replacing the first-mode subtitle.
  const openLetter = 'SPA'[G.ball.skillLane];
  if (G.ball.inLane && (G.ball.skillLane !== uiCache.openLane || (dmd.cur && dmd.cur.openLane && dmd.cur.text !== 'BALL 1 · LANE ' + openLetter))) {
    uiCache.openLane = G.ball.skillLane;
    syncLane(openLetter);
  }
  const readyOn = readyLeft > 0 && !paused;
  if (readyOn) {
    dmd.clear();
    dmd.center('READY', 9, 2);   // W6-S5-03 / W4-S1-06: overlay READY without aging or pruning active/queued callouts
  } else {
    if (!demo) {
      pruneSpentCues();
      if (dmd.frame(t * 1000, dmdBase, reduced, isDmdValid)) dmdPruned = true;
    } else dmd.frame(t * 1000, dmdBase, reduced);
  }
  // repaint the dot canvas only when a dot changed (4,096 dots is real work on a phone)
  if (!lastDots || lastDots.length !== dmd.buf.length || dmd.buf.some((v, i) => v !== lastDots[i]) || dmdCanvas.width !== lastDmdW) {
    paintDMD(dmdCtx, dmd, dmdCanvas.width, dmdCanvas.height);
    lastDots = dmd.buf.slice(); lastDmdW = dmdCanvas.width;
  }
  // side panel: touch the DOM only when a value changes
  const p = G.player;
  const saveLeft = !demo && G.scene === 'game' && !p.tilted && G.ball.saveUntil > G.t ? ' · SAVE ' + Math.ceil(G.ball.saveUntil - G.t) + 's' : '';   // the ball save running: how long is left
  const wins = G.f.modesWon.reduce((x, y) => x + y, 0), winsText = `Wins ${wins}/${LADDER.wizardWins}`, ladder = `${winsText} · Mountain Tower ${G.f.towerLevel}/3`;   // W6-S2-06: the ramp's tower, not the Tower Climb mode
  // W5-S3-04 / W5-S4-03: keep #score populated during active play so .score-line height stays fixed, crossfade over 120 ms on desktop, and pulse 1.06x on >=25k score jumps
  const scoreOn = !demo && (!!dmd.cur || touchChip());
  const oldBadge = uiCache.runBadge, oldTilt = uiCache.tilt, oldBall = uiCache['#ballno'];
  if (!demo) {
    if (p.score - lastScore >= BIG_SCORE_JUMP && !reduced) {
      scoreEl.classList.remove('score-pop');
      void scoreEl.offsetWidth;
      scoreEl.classList.add('score-pop');
    }
    lastScore = p.score;
  } else {
    lastScore = 0;
    scoreEl.classList.remove('score-pop');
  }
  if (scoreOn !== uiCache.scoreOn) {
    uiCache.scoreOn = scoreOn;
    scoreEl.classList.toggle('on', scoreOn);
    if (scoreOn) scoreEl.removeAttribute('aria-hidden');
    else scoreEl.setAttribute('aria-hidden', 'true');
  }
  setText('#ballno', demo ? 'Demo' : G.scene === 'over' ? 'Game over' : 'Ball ' + p.ball + ' of ' + p.ballsPerGame);
  // W5-S1-02: compact DAILY / PRACTICE / non-Standard difficulty pill beside #ballno during active play
  const badge = demo || G.scene === 'over' ? null : G.daily ? ['daily', 'DAILY', 'Daily table'] : G.settings.practice ? ['practice', 'PRACTICE', 'Practice game, unranked'] : G.difficulty !== 'standard' ? ['diff', G.difficulty.toUpperCase(), (G.difficulty === 'easy' ? 'Easy' : 'Expert') + ' table'] : null;
  const bk = badge ? badge[0] + ':' + badge[1] : '';
  if (bk !== uiCache.runBadge) {
    uiCache.runBadge = bk;
    const el = $('#runbadge');
    el.hidden = !badge;
    el.className = badge ? 'run-badge ' + badge[0] : 'run-badge';
    el.textContent = badge ? badge[1] : '';
    el.setAttribute('aria-label', badge ? badge[2] : '');
  }
  // W1-S3-03: the tilt warnings this ball has had stay in view (the callout is up for 1.2 s): 'Tilt' and a dot for each warning, an open dot for each left
  const allowed = (DIFFICULTY[G.difficulty] || DIFFICULTY.standard).tiltAfter, warned = !demo && G.scene === 'game' && !p.tilted ? Math.min(p.warnings, allowed) : 0;
  const tw = warned ? warned + '/' + allowed : '';
  if (tw !== uiCache.tilt) {
    uiCache.tilt = tw;
    const el = $('#tiltwarn');
    el.hidden = !warned;
    el.textContent = warned ? 'Tilt ' + '\u25cf'.repeat(warned) + '\u25cb'.repeat(allowed - warned) : '';
    el.classList.toggle('last', warned >= allowed);
    el.setAttribute('aria-label', warned ? `Tilt warnings: ${warned} of ${allowed}` + (warned >= allowed ? ', the next one tilts' : '') : '');
  }
  // Measure with the final ball number, badge and warning in place.
  const digits = demo ? '' : fmt(p.score);
  if (digits === uiCache['#score'] && (oldBadge !== bk || oldTilt !== tw || oldBall !== uiCache['#ballno'])) fitLine('#score');
  setLine('#score', digits);
  // W6-S1-04: in the Valley, or any multiball with a paused mode, the climax leads and the paused mode follows in two words ('Derby held'),
  // so the live clock, multiplier and shots are never the part a narrow phone or 130% text cuts off
  const held = !!(G.mode && G.mode.paused != null), peak = held || !!(G.mb && G.mb.kind === 'valley' && !G.mb.cooldown);
  const modeName = G.mode ? (G.mode.id === 'raid' ? 'Raid! 1967' : modeShort(G.mode.i)) : '';   // fact: raid
  const modeOnly = !G.mode ? '' : held ? modeName + ' held' : `${modeName} · ${G.mode.id === 'derby' ? (G.mode.progress | 0) + '% · ' + PLACES[derbyPlace(G.mode)].toLowerCase() : G.mode.id === 'raid' && G.mode.phase === 2 ? 'Hurry up ' + hurry(G.mode) : (G.mode.progress | 0) + '/' + G.mode.need} · ${Math.ceil(modeLeft(G))}s`;
  const mr = multiballRescueActive(G) ? G.ball.mbRestart : null;
  const mbText = G.mb ? mbWords(G.mb, touchChip()) : mr ? 'Restart MB · ' + Math.max(1, Math.ceil(mr.until - G.t)) + 's · ' + (touchChip() ? 'Arl/Vap' : 'Arlington or Vapors') : '';   // W1-S3-01 / W1-S4-07 / W5-S1-04 / W2-P-N02: live multiball or two-hole restart hurry-up state
  const boilTag = !demo && G.scene === 'game' && !p.tilted && isBoiling(G) ? ' · 2X BOIL' : '';   // W1-S4-01: active 143 F Boil 2x playfield indicator
  const modeText = (held ? [mbText, modeOnly] : [modeOnly, mbText]).filter(Boolean).join(' · ');   // W1-S2-02: a multiball under a mode is named beside it, not hidden
  // W2-S5-04: the backglass panel's halo follows the 143 F Boil, a multiball and the Valley of the Vapors (round the panel only, CD-WF2-01)
  const live = !demo && G.scene === 'game' && !p.tilted, mbOn = live && G.mb && !G.mb.cooldown;
  const gs = (live && isBoiling(G) ? 'b' : '') + (mbOn ? (G.mb.kind === 'valley' ? 'v' : 'm') : '');
  if (gs !== uiCache.glassState) { uiCache.glassState = gs; const gl = $('#glass').classList; gl.toggle('st-boil', gs.includes('b')); gl.toggle('st-mb', gs.includes('m')); gl.toggle('st-valley', gs.includes('v')); }
  const pill = demo ? '' : touchChip() ? statusPill(saveLeft.slice(3), [modeText, boilTag.slice(3)].filter(Boolean).join(' · '), ladder, peak, winsText) : (modeText || ladder) + boilTag + saveLeft;
  const shortPill = pill.includes(' · Arlington or Vapors') ? pill.replace(' · Arlington or Vapors', ' · Arl/Vap') : pill.includes(' · Mountain Tower ') ? pill.replace(' · Mountain Tower ', ' · Mt. Tower ') : pill.includes('Arlington Multiball · ') ? pill.replace('Arlington Multiball · ', 'Arlington · ') : null;
  setLine('#modeline', pill, shortPill);
  // the callout banner (P-N01 / W5-P-N05 / W5-S4-04 / W5-S3-05): priority-tiered enter/exit transitions docked in #side clear of #table & arch
  const co = readyOn ? READY_CALLOUT : calloutBanner(dmd.cur, G);
  const canCo = !demo && G.scene === 'game' && app.settings.callouts && coachEl.hidden;
  // W6-S4-02 (CD-WF6-17) / W2-P-N01 (CD-WF2-12) / W5-S3-05: the banner is for the display's callouts only, docked off #table in #side.
  // On multiball scene intros, show concise scene identity (plus stacked modeOnly if stacked) so #modeline & DMD own the live action without a 3rd redundant copy.
  const showCo = canCo && !!co;
  const climax = !!(showCo && co && (co.prio || 0) >= 3);
  const coKey = showCo ? `${co ? co.text || '' : ''}|${climax ? 1 : 0}` : '';
  const prunedNow = dmdPruned;
  dmdPruned = false;
  if (showCo) {
    const wasOut = !uiCache.callout || calloutExitLeft > 0;
    calloutExitLeft = 0;
    calloutEl.classList.remove('exiting');
    const coAnim = co && co.anim, coMbIntro = !!(coAnim && (coAnim === 'multiball' || coAnim.kind === 'multiball'));
    setText('#co-t', co ? co.text || '' : ''); setText('#co-s', !co || coMbIntro ? '' : String(co.sub || '')); setText('#co-m', coMbIntro ? modeOnly : modeText);
    if (climax !== uiCache.coClimax) { uiCache.coClimax = climax; calloutEl.classList.toggle('climax', climax); }
    if (wasOut) {
      uiCache.callout = true;
      calloutEl.hidden = false;
      if (!reduced) { calloutEl.style.animation = 'none'; void calloutEl.offsetWidth; calloutEl.style.animation = ''; }
    } else if (coKey !== uiCache.coKey && !reduced) {
      calloutEl.style.animation = 'none'; void calloutEl.offsetWidth; calloutEl.style.animation = '';
    }
    uiCache.coKey = coKey;
  } else if (uiCache.callout) {
    if (!canCo || reduced || paused || dmd.cur || prunedNow) hideCalloutNow();   // hide immediately when suppressed/retired/reduced; fade out 120 ms on natural callout expiry (W5-P-N05 / W5-S4-04)
    else if (calloutExitLeft <= 0) {
      calloutExitLeft = CALLOUT_EXIT;
      calloutEl.classList.add('exiting');
    }
  }
  const showLaunch = !demo && !paused && launchReady(G);   // only for a served ball: never over the right flipper's thumb while the table plunges a saved, kicked back or multiball ball (W5-S3-01)
  const mg = demo ? '' : G.f.modesPlayed.map((p, i) => ((G.mode && G.mode.i === i) || (G.mb && G.mb.kind === 'valley' && !G.mb.cooldown) ? 'on' : G.f.modesWon[i] ? 'won' : p ? 'played' : !G.mode && !G.mb && i === nextModeIndex(G.f) ? 'next' : '')).join(',');
  if (mg !== uiCache.mg) {
    uiCache.mg = mg;
    const cls = mg.split(',');
    const STATE_WORD = { on: 'active', won: 'won', played: 'played', next: 'next' };
    document.querySelectorAll('#modegrid li').forEach((li, i) => {
      const c = cls[i] || '';
      li.className = c;
      const lbl = demo ? li.textContent : `${li.textContent}: ${STATE_WORD[c] || 'unplayed'}`;
      li.setAttribute('aria-label', lbl);
      li.title = lbl;
      if (c === 'on') li.setAttribute('aria-current', 'true');
      else li.removeAttribute('aria-current');
    });
  }
  // the wins bar under the modes, with a notch at the win that lights the extra ball: filled once that has been given, or the game's extra balls are used up (W5-S3-01)
  const eb = !demo && (G.f.ebLitByModes || p.eb >= EB_CAP), won = demo ? 0 : Math.min(wins, LADDER.wizardWins), wb = demo ? '' : won + (eb ? 'e' : '');
  if (wb !== uiCache.wb) {
    uiCache.wb = wb;
    const grid = $('#modegrid');
    grid.style.setProperty('--wins', won / LADDER.wizardWins); grid.style.setProperty('--eb', LADDER.ebWins / LADDER.wizardWins);
    grid.classList.toggle('eb-done', eb);
    grid.setAttribute('aria-label', demo ? 'Modes' : `Modes: ${won} of ${LADDER.wizardWins} wins` + (eb ? '' : `, extra ball at ${LADDER.ebWins}`));
  }
  if (showLaunch !== uiCache.launch) { $('#b-launch').classList.toggle('ready', showLaunch); gauge.classList.toggle('ready', showLaunch); uiCache.launch = showLaunch; }
  const powerPull = interp.cancelPull || (showLaunch ? rod.pull : 0);
  const pullFrac = Math.max(0, Math.min(G.w.plunger.maxPull, powerPull)) / G.w.plunger.maxPull;
  const pw = pullFrac.toFixed(3);
  const lit = showLaunch && G.ball.inLane ? G.ball.skillLane : -1;   // the lane the skill shot is lit on: its mark on the Launch bar turns gold
  if (lit !== uiCache.skill) { uiCache.skill = lit; for (const marks of [skillMarks, gaugeMarks]) marks.forEach((m, i) => m.classList.toggle('lit', i === lit)); }
  const band = lit >= 0 ? SKILL_LANES[lit] : null;
  const inBand = !!(band && G.w.plunger.holding && pullFrac >= band[0] && pullFrac <= band[1]);
  const ibKey = inBand ? lit : -1;
  if (ibKey !== uiCache.inBand) {
    uiCache.inBand = ibKey;
    launchBtn.classList.toggle('in-band', inBand);
    gauge.classList.toggle('in-band', inBand);
    launchLbl.textContent = inBand ? 'Release' : 'Launch';
    for (const marks of [skillMarks, gaugeMarks]) marks.forEach((m, i) => m.classList.toggle('in-band', i === ibKey));
  }
  if (pw !== uiCache.power) { $('#power').style.setProperty('--p', pw); gauge.style.setProperty('--p', pw); uiCache.power = pw; }
}

// ------------------------------------------------------------------------------------------------- hooks
window.__game = {
  // the Android Back guard (armBackGuard): {android: true|false} turns the Android behaviour (the guard and the edge insets) on or off; {arm: true} arms it now if a game is on
  backGuard(o) {
    if (o && typeof o.android === 'boolean') { BG.android = o.android; document.documentElement.classList.toggle('android', o.android); if (!o.android) disarmBackGuard(); }
    if (o && typeof o.android === 'boolean') resize();
    if (o && o.arm) armBackGuard();
    return { android: BG.android, armed: BG.armed, onEntry: onGuardEntry(), live: backGuardLive(), arms: BG.arms, caught: BG.caught };
  },
  paused: false,
  ladder: false,   // tests: rotate the first mode of each game as a player's games do; off under test so a game starts at Soak
  demoRestMs: null,   // tests: how long (ms) the title may sit untouched before the demo rests; null is the usual 30 s, and never under test
  overDelay: null,   // tests: how long (ms) after the last ball the entry or game-over card waits; null is the usual delay
  toastHoldSec: null,   // tests: how long (s) each goal toast holds before its 140 ms exit; null is TOAST_SEC
  readyMs: null,   // tests: how long (ms) the resume beat holds a loose ball (W6-S5-03); null is READY_SEC
  handoffWaitMs: null,   // tests: wait slice (ms) before yielding & rescheduling 3D handoff (W3-S4-08); null is HANDOFF_WAIT_MS
  handoffHold: null,   // tests: optional async gate right after v3.warm() to test delayed final readiness (W3-S4-08)
  overPending() { return !!overTimer; },
  slowmo: false,   // tests: let the ball-save slow motion run (it is off under test so timing stays exact)
  seed(n) { G.rng = createGame(T, { seed: n }).rng; G.seedValue = n; return n; },
  getState() {
    const s = gameState(G);
    s.paused = paused || this.paused; s.demo = demo; s.daily = G.daily || null; s.practice = !!G.settings.practice; s.view = view ? view.kind : null; s.tier = view && view.tier ? view.tier : null; s.gfx = view && view.info ? view.info() : null;
    s.lamps = lampStates(G, LAMPS, now(), reducedMotion(), coachStep()); s.lampShow = G.lampShow ? G.lampShow.name : null; s.dmd = { text: dmd.cur ? dmd.cur.text : null, sub: dmd.cur ? dmd.cur.sub : null, queue: dmd.queue.map((q) => q.text), line: demo ? null : statusLine() };
    s.newerSave = newerSave(); s.screen = screens.current; s.settings = { ...app.settings }; s.reduced = reducedMotion(); s.timeScale = timeScale; s.scores = loadScores(demo ? app.scoresBalls() : G.player.ballsPerGame, demo ? app.scoresDiff() : G.difficulty); s.frame = frameNo; s.drawn = drawn; s.resting = demoResting(performance.now()); s.ready = readyLeft > 0 ? Math.max(0.001, +readyLeft.toFixed(3)) : 0;
    s.audio = { dips: audio.dips, ctx: !!audio.ctx, state: audio.ctx ? audio.ctx.state : null, hold: audio.hold, paused: audio.paused, played: [...audio.played], audible: [...audio.audible], demoPlayed: [...audio.demoPlayed], pans: { ...audio.pans }, depths: { ...audio.depths }, roll: { ...audio.roll }, charge: { ...audio.charge }, lastDuck: audio.lastDuck ? { ...audio.lastDuck } : null, ...audioNow() };
    return s;
  },
  setState(s) { setGameState(G, s); if (s && s.physics) { frozenAlpha = null; prev.delete('fa'); prev.set('fl', G.w.flippers.map((f) => f.angle)); prev.set('pl', G.w.plunger.pull); for (const b of G.w.balls) prev.set(b.id, [b.x, b.y, b.z]); } pruneLive(); return true; },
  dmdRows() { return Array.from({ length: 32 }, (_, y) => Array.from(dmd.buf.slice(y * 128, y * 128 + 128)).join('')); },   // tests: the display's dots, a row of 0-3 levels each (W1-S3-01)
  progress() { return app.progress(); },
  scores(balls, difficulty) { return loadScores(balls ?? app.scoresBalls(), difficulty ?? app.scoresDiff()); },
  applySettings(o) { app.applySettings(o); return { ...app.settings }; },
  modeInfo() { return view && view.modeInfo ? view.modeInfo() : null; },
  artInfo() { return view && view.artInfo ? view.artInfo() : null; },
  floorAt(x, y) { return view && view.floorAt ? view.floorAt(x, y) : null; },   // tests: the painted floor's colour at (x, y) table mm (W2-S3-13)
  glowInfo() { return view && view.glowInfo ? view.glowInfo() : null; },
  vfxInfo() { return view && view.vfxInfo ? view.vfxInfo() : null; },
  accentInfo() { return lastAccents.map((a) => ({ k: a.e.k, name: a.e.name || null, sw: a.sw || null, cause: a.e.cause || null, rank: a.rank, role: a.role, t: +a.e.t.toFixed(4) })); },
  landmarkInfo() { return view && view.landmarkInfo ? view.landmarkInfo() : null; },
  solidPoints(lo, hi) { return view && view.solidPoints ? view.solidPoints(lo, hi) : null; },   // tests: corner points of the 3D table's solid parts inside a box (table mm)
  hardwareInfo() { return view && view.hardwareInfo ? view.hardwareInfo() : null; },
  bumperInfo() { return view && view.bumperInfo ? view.bumperInfo() : null; },
  nameInfo() {
    syncRowStrip();
    const info = view && view.nameInfo ? view.nameInfo() : null;
    if (info && info.dock === 'strip' && rowStripEl && !rowStripEl.hidden) {
      const tr = tableEl.getBoundingClientRect(), el = rowStripEl.querySelector('[data-flash="1"]');
      if (el) { const r = el.getBoundingClientRect(); info.rect = [r.left - tr.left, r.top - tr.top, r.right - tr.left, r.bottom - tr.top]; info.px = +parseFloat(getComputedStyle(el).fontSize).toFixed(2); }
    }
    return info;
  },
  tagInfo() {
    syncRowStrip();
    const info = view && view.tagInfo ? view.tagInfo() : null;
    if (info && rowStripEl && !rowStripEl.hidden) {
      const tr = tableEl.getBoundingClientRect();
      for (const q of info.tags) if (q.dock === 'strip') {
        const el = rowStripEl.querySelector(`[data-house="${q.i}"]`);
        if (el) { const r = el.getBoundingClientRect(); q.rect = [r.left - tr.left, r.top - tr.top, r.right - tr.left, r.bottom - tr.top]; q.px = +parseFloat(getComputedStyle(el).fontSize).toFixed(2); }
      }
    }
    return info;
  },
  bumpFonts() { if (view2d && view2d.bumpFonts) view2d.bumpFonts(); if (view3d && view3d.bumpFonts) view3d.bumpFonts(); return true; },
  collectMarkInfo() { return view && view.collectMarkInfo ? view.collectMarkInfo() : null; },
  rescueMarkInfo() { return view && view.rescueMarkInfo ? view.rescueMarkInfo() : null; },
  materialInfo() { return view && view.materialInfo ? view.materialInfo() : null; },
  perfInfo(reset = false) { const r = tableEl.getBoundingClientRect(); return { view: view ? view.kind : null, tier: view && view.tier ? view.tier : null, dpr: window.devicePixelRatio || 1, tableRect: [+r.width.toFixed(2), +r.height.toFixed(2)], ...(view && view.perfInfo ? view.perfInfo(reset) : {}) }; },
  glInfo() { return { lost: gl.lost, losses: gl.losses, back: gl.back, met: gl.met }; },   // tests: the WebGL context's losses and the builds that found it lost (W6-S6-02)
  loadInfo() { return { upgrading, view3d: !!view3d, packs3d: [...pack3dP.keys()], three: !!threeP, attempts: { ...load3d.attempts }, parsed: load3d.parsed, placed: load3d.placed, houses: view3d ? view3d.houses : 0, fail: load3d.fail }; },
  handoffInfo() { return { ...handoff, canHandoff: canHandoff3D(), upgrading, pending: !!pending3d, transitions: handoff.transitions.slice(-40) }; },
  governor(frames) { return view3d && view3d.governorFeed ? view3d.governorFeed(frames) : null; },   // tests: frames [interval ms, work ms] through the 3D table's governor, and what it knows (W6-S6-01)
  plasticInfo() { return view2d && view2d.plasticInfo ? view2d.plasticInfo() : null; },   // tests: the flat table's unlit insert plastics (W6-S4-04)   // tests: the live Row houses' name tags (W6-S4-03)
  litZones() { return view2d && view2d.litZones ? view2d.litZones() : null; },   // tests: the lit ranges the flat table steps over (W6-S4-04 follow-up)
  labelInfo() { return view && view.labelInfo ? view.labelInfo() : null; },
  labelLayer() { return !!(view && view.labelInfo && view.labelInfo().length); },
  art2d() { return !!(view2d && view2d.hasArt()); },
  markers2d() { return view === view2d && view2d.markerInfo ? view2d.markerInfo() : null; },   // tests: the flat table's landmark marks (W3-S1-03)
  highlight() { return view && view.highlightInfo ? view.highlightInfo() : null; },
  viewScreen(x, y, h = 0) { return view.toScreen(x, y, h); },
  viewScale(x, y) { const a = view.toScreen(x, y), b = view.toScreen(x + 100, y); return Math.hypot(b[0] - a[0], b[1] - a[1]) / 100; },
  coach() { return { active: coach.active, armed: coach.armed, step: coach.step, stepId: coach.stepId, text: coach.text, kind: coach.kind, shown: !coachEl.hidden, seen: app.settings.tipsSeen, shownIds: [...coach.shownIds], pending: [...coach.pending] }; },
  toast() { return { shown: !toastEl.hidden, goal: toastNow, waiting: [...toastQ], docked: toastEl.parentNode === $('#side .info'), left: +Math.max(0, toastLeft).toFixed(3), phase: toastPhase, exitLeft: +Math.max(0, toastExitLeft).toFixed(3) }; },   // tests: the goal toast (W2-S4-05, W5-S3-02, W5-P-N04, W5-S4-04)
  liveState() { return { text: live.textContent, pending: liveQ.map((q) => ({ text: q.text, kind: q.kind })), active: !!liveTimer }; },   // tests: prioritized #live region state (W5-S5-05)
  saveStatus() { return { newerSave: newerSave(), storageFailed: storageFailed(), noticeShown: !!(saveNoticeEl && !saveNoticeEl.hidden), noticeText: saveNoticeEl && !saveNoticeEl.hidden ? saveNoticeText.textContent : '' }; },   // tests: cross-tab & QuotaExceededError state (W6-S6-02)
  timingInfo() {
    const t = now(), drawAlpha = frozenAlpha != null ? frozenAlpha : lastAlpha, simT = G.t - (1 - drawAlpha) * TICK;
    let kp = null;
    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i];
      if (e.k !== 'kickPrep' || !G.w.balls.some((b) => b.held && !b.held.drained && (e.sw == null || G.T.swName[b.held.sw] === e.sw) && (e.ball == null || e.ball === b.id))) continue;
      const age = renderClock == null && e.startT != null ? simT - e.startT : t - e.t;
      const dur = e.dur || 0.16;
      if (age >= 0 && age < dur) { kp = { sw: e.sw || null, ball: e.ball ?? null, age: +age.toFixed(4), left: +Math.max(0, dur - age).toFixed(4), dur }; break; }
    }
    return {
      acc, timeScale: +timeScale.toFixed(4), slowLeft: +slowLeft.toFixed(4), effects: effects.length, clock: +t.toFixed(4), paused, pausedClock: playFrozen(),
      ready: +(readyLeft > 0 ? readyLeft : 0).toFixed(4),
      alpha: +drawAlpha.toFixed(4),
      dmdAge: dmd.cur && dmd.cur.start != null ? Math.round(t * 1000 - dmd.cur.start) : null,
      dmdLeft: dmd.cur ? Math.round(dmd.remaining(t * 1000)) : 0,
      kickPrep: kp,
      autoPull: activeAutoPull ? { ball: activeAutoPull.ball, startT: +activeAutoPull.startT.toFixed(4), dur: activeAutoPull.dur, age: +Math.max(0, simT - activeAutoPull.startT).toFixed(4) } : null,
      visual: view3d && view3d.visualInfo ? view3d.visualInfo() : null,
    };
  },   // tests: pause/READY freeze & timing hygiene (W4-P-N01 / W4-S2-03 / W4-S1-06)
  inputInfo() { return { ...input.state(), launchHeld: launchPtr !== null, plungeOwner }; },   // tests: multi-input state-machine hygiene (W4-S2-01 / W4-S2-02)
  setToday(d) { setToday(d); if (screens.current === 'title') screens.title(); return todayKey(); },
  startDaily() { app.startDaily(); return G.daily; },
  audioList() { return audioList(); },
  audioRender(name, seconds, wantWav, intensity, vol) { return audioRender(name, seconds, wantWav, intensity, vol); },
  cueRender(name, opts) { return cueRender(name, opts); },
  duckRender(events, opts) { return duckRender(events, opts); },   // tests: the music bus's ducking gain over scripted events (W4-S4-02)
  rideRender(events, opts) { return rideRender(events, opts); },   // tests: the contact ride's gain over scripted strikes (W6-S1-01, ruling 80)
  rollRender(seconds, wantWav) { return rollRender(seconds, wantWav); },
  chargeRender(seconds, wantWav) { return chargeRender(seconds, wantWav); },
  rimLevel(name) { return view && view.rimLevel ? view.rimLevel(name) : null; },   // tests: how bright the white rim of a lamp is drawn (3D view)
  rimInfo() { return view && view.rimInfo ? view.rimInfo() : null; },
  rowPadInfo() { return view && view.rowPadInfo ? view.rowPadInfo() : null; },   // tests: the wanted Row houses' rest pads and gold under-rings (W6-S4-01)
  drawnFlippers(alpha) { return interpolated(alpha).flippers.map((f) => f.angle); },   // tests: the angles the picture would draw at this fraction of a tick
  drawnPose(alpha) { const p = interpolated(alpha); return { flippers: p.flippers.map((f) => ({ side: f.side, x: f.x, y: f.y, angle: f.angle })), balls: p.balls.map((b) => ({ id: b.id, x: b.x, y: b.y, z: b.z, layer: b.layer, held: b.held })) }; },   // tests: shared resolved bat/ball pose (W4-S1-02)
  drawnShooter() { return drawnSeat && { id: drawnSeat.id, y: drawnSeat.y }; },
  visualInfo() { return view && view.visualInfo ? view.visualInfo() : null; },
  renderAlpha(alpha) { const a = Math.max(0, Math.min(1, alpha)); if (this.paused) frozenAlpha = a; render(a); return view && view.visualInfo ? view.visualInfo() : null; },
  isIdle() { return !loading && (!view || !view.busy || !view.busy()); },
  get boundaryPending() { return boundaryPending; },
  get pendingClear() { return pendingClear; },
  step(n = 1, alpha = 1) { const a = Math.max(0, Math.min(1, alpha)), sc = this.paused && !playFrozen() && renderClock == null; for (let i = 0; i < n; i++) { if (sc) playClock += TICK; stepOneTick(); } applyAudioMix(); if (!demo && G) checkGoals(); if (this.paused) frozenAlpha = a; render(a); return G.w.tick; },
  pause() { this.paused = true; return true; },
  resume() { this.paused = false; if (!playFrozen()) frozenAlpha = null; lastNow = performance.now(); return true; },
  scene(name) {
    if (name === 'title') { resumeAudio(); startDemo(); screens.title(); }
    else if (name === 'game') { app.start(); }
    else if (name === 'settings') screens.settings('title');
    else if (name === 'help') screens.help('title');
    else if (name === 'scores') screens.scores('title');
    else if (name === 'credits') screens.credits('title');
    else if (name === 'records') screens.records('title');
    else if (name === 'pause') { if (demo) app.start(); pause(); }
    else if (name === 'over') { if (demo) app.start(); api.endMode(G, false); G.scene = 'over'; applyAudioMix('results'); startMusic('results'); screens.over(G.player.score, 0, false, null, false, didOf(), nextRunOf()); }
    return screens.current || G.scene;
  },
  newGame(o = {}) { if (o.balls) app.settings.balls = o.balls; if (o.difficulty) app.settings.difficulty = o.difficulty; app.start(); if (o.seed != null) { resetVisualState(); G = createGame(T, { seed: o.seed }); gameGen++; newGame(G, { balls: o.balls || 3, practice: o.practice != null ? !!o.practice : app.settings.practice, difficulty: app.settings.difficulty, seed: o.seed }); refreshBeat(); lastScore = G.player.score; dmd.queue.length = 0; dmd.cur = null; } return true; },
  act(name, ...a) {
    const w = G.w;
    switch (name) {
      case 'flip': flipper(G, a[0], a[1] !== false); return true;
      case 'flipAt': { const t0 = w.tick * TICK; flipper(G, a[0], true, t0 + a[1] / 1000); flipper(G, a[0], false, t0 + (a[1] + (a[2] || 250)) / 1000); return true; }
      case 'plunge': autoPlunge(w, a[0] ?? 0.85); syncAsyncPlunge(); return true;
      case 'nudge': nudge(G, a[0] || 'up'); return true;
      case 'placeBall': { const b = w.balls.find((q) => !q.held) || addBall(w, 0, 0); Object.assign(b, { x: a[0], y: a[1], px: a[0], py: a[1], vx: a[2] || 0, vy: a[3] || 0, layer: a[4] || LAYER.FIELD, held: null }); prev.set(b.id, [b.x, b.y, b.z]); G.ball.inLane = false; pruneLive(); return b.id; }
      case 'addBall': return addBall(w, a[0], a[1], a[2] || 0, a[3] || 0).id;
      case 'clearBalls': for (const b of [...w.balls]) removeBall(w, b); pokeHandoff(); return true;
      case 'clock': renderClock = a[0] == null ? null : a[0] / 1000; return true;
      case 'dmdClear': dmd.queue.length = 0; dmd.cur = null; return true;   // tests: drop the display's callouts, so its own screen shows (W1-S3-01)
      case 'tier': app.applySettings({ tier: a[0] }); return view ? view.kind + ':' + (view.tier || '') : null;
      case 'mode': api.startMode(G, a[0]); return G.mode && G.mode.id;
      case 'endMode': api.endMode(G, !!a[0]); return !G.mode;
      case 'award': return mystery(G, a[0]);
      case 'lamps': G.lampShow = { name: a[0], until: G.t + (a[1] || 3) }; return true;
      case 'camera': if (view && view.setCamera) view.setCamera(a[0]); return true;
      case 'lampLevel': return view && view.lampLevel ? view.lampLevel(a[0]) : null;
      case 'switch': { const id = G.T.sw[a[0]]; G.w.events.push({ t: a[1] || 'hit', sw: id, speed: 1000, dir: 1, ball: (w.balls[0] || {}).id, x: a[2] }); return id; }
      case 'multiball': (api[{ arlington: 'startArlington', soak: 'startGrandSoak', valley: 'startValley' }[a[0]]])(G); return true;
      case 'demo': if (a[0]) { screens.close(); startDemo(); } return demo;
    }
    return false;
  },
};

// ------------------------------------------------------------------------------------------------- boot
(async function boot() {
  try {
    document.documentElement.classList.toggle('large-type', app.settings.textScale > 1);
    document.documentElement.style.setProperty('--text-scale', app.settings.textScale);
    motionClasses();
    setVolumes({ sound: app.settings.sound, music: app.settings.music, ambience: app.settings.ambience, volume: app.settings.volume, sfxVol: app.settings.sfxVol, musicVol: app.settings.musicVol, ambienceVol: app.settings.ambienceVol });
    startLoads();   // the downloads start now and run while the title is built (upgradeTo3D joins them)
    try { dmd.art = makeSilhouettes(); } catch { /* optional */ }
    initView2D();
    startDemo();
    screens.title();
    offerPending();
    if (qs.get('debug') === 'physics') debugReadout();
    lastNow = performance.now();
    requestAnimationFrame((ts) => {
      frame(ts);   // the first frame is drawn under the loading card, then the card goes: the title is usable from here
      window.__bootMs = window.__titleMs = Math.round(performance.now());
      $('#boot').hidden = true;
    });
    await upgradeTo3D();
    loading = false;
    window.__readyMs = Math.round(performance.now());
  } catch (e) {
    $('#boot').hidden = true;
    const b = $('#boot-error'); b.hidden = false; b.textContent = 'Spa City Pinball could not start: ' + e.message;
    throw e;
  }
})();
