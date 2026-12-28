// Keyboard, mouse, touch and gamepad → game actions, with event timestamps so flips land on the right physics substep.
// Held keys use keydown/keyup only (auto-repeat ignored). Touch and mouse: left / right half of the table area flips that
// side; the plunger button pulls while held; two fingers landing together on one side nudge. The gamepad flips, plunges,
// nudges with the stick, and steers the menus.

export const KEYS = {
  flipL: ['ShiftLeft', 'KeyZ', 'ArrowLeft'],
  flipR: ['ShiftRight', 'Slash', 'ArrowRight'],
  plunge: ['Space', 'Enter', 'ArrowDown', 'NumpadEnter'],
  nudgeL: ['KeyX'], nudgeR: ['Period'], nudgeU: ['ArrowUp'],
  pause: ['Escape', 'KeyP'],
  mute: ['KeyM'],   // silences everything; again to bring it back
  tips: ['KeyT'],   // skips the first-game tips while they show
};

const SHIFTS = ['ShiftLeft', 'ShiftRight'];

// Settings can give each of these one key of the player's choice (settings.keys, action -> KeyboardEvent.code); an action without one keeps its list above.
export const REBIND = ['flipL', 'flipR', 'plunge', 'nudgeL', 'nudgeR', 'nudgeU'];
export const ACTION_NAME = { flipL: 'Left flipper', flipR: 'Right flipper', plunge: 'Plunger', nudgeL: 'Nudge left', nudgeR: 'Nudge right', nudgeU: 'Nudge up', pause: 'Pause', mute: 'Mute', tips: 'Skip tips' };
export const RESERVED = ['Escape', 'Tab'];   // Escape cancels and backs out; Tab moves between buttons
export const TOUCH_ZONES = { nudgeTop: 0.28, chordMs: 60 };   // W2-S4-10: single source of truth for upper-28% 3-way nudge and <=60 ms same-side chord
const DEFAULT_KEYS = Object.fromEntries(REBIND.map((a) => [a, [...KEYS[a]]]));
export function applyKeys(custom) { for (const a of REBIND) KEYS[a] = custom && typeof custom[a] === 'string' ? [custom[a]] : [...DEFAULT_KEYS[a]]; }
export const customKeys = () => REBIND.some((a) => KEYS[a].join() !== DEFAULT_KEYS[a].join());
const NAMES = { ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt', AltRight: 'Right Alt', Space: 'Space', Enter: 'Enter', NumpadEnter: 'Num Enter', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
  Slash: '/', Period: '.', Comma: ',', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\',Backquote: '`', Minus: '-', Equal: '=', Backspace: 'Backspace', CapsLock: 'Caps Lock' };
export const keyName = (code) => NAMES[code] || code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ');
// the keys that mean an action, as the player reads them ('Left Shift · Z · ←'); the keypad's Enter is left out of the list
export const keyList = (a) => KEYS[a].filter((c) => c !== 'NumpadEnter').map(keyName).join(' · ');
// which action a key code already belongs to, for the rebinding screen: null when it is free
export const keyOwner = (code) => Object.keys(KEYS).find((a) => KEYS[a].includes(code)) || null;

// `wings`: the parts of the cabinet beside the table. A finger on one flips its side too, so a table drawn narrower is no smaller to the thumbs (W2-S3-04).
export function createInput(target, handlers, wings = []) {
  const down = new Map();   // physical code → action accepted on keydown, even after focus or bindings change
  const staleKeys = new Set();   // physical codes cancelled mid-hold (e.g. cross-tab charge rebind, tilt) until keyup or fresh non-repeat press
  const touches = new Map();  // id → { a: action, at: start time, nudge: boolean }
  const mice = new Map();   // pointer id -> action
  const pad = { key: null, inMenu: false, synced: 0, scrollCarry: false, prev: {}, carry: {}, menu: {}, stick: { l: false, r: false, u: false, d: false } };
  const PAD_HOLD = ['flipL', 'flipR', 'plunge'];
  const which = (code) => Object.keys(KEYS).find((k) => KEYS[k].includes(code));
  const isSide = (a) => a === 'flipL' || a === 'flipR';
  const keyHeld = (a) => { for (const action of down.values()) if (action === a) return true; return false; };
  const touchHeld = (a) => { for (const o of touches.values()) if (o.a === a && !o.nudge) return true; return false; };
  const mouseHeld = (a) => { for (const action of mice.values()) if (action === a) return true; return false; };
  const padHeld = (a) => !!pad.prev[a];
  // W4-S2-04: aggregate flipper side ownership across keyboard, touch, mouse and gamepad so overlapping sources raise
  // once on the first owner and drop once when the last owner leaves; plunge keeps single-source ownership in main.js.
  const sideHeld = (a) => keyHeld(a) || touchHeld(a) || mouseHeld(a) || padHeld(a);
  const held = (a) => (isSide(a) ? sideHeld(a) : keyHeld(a));
  const release = (code, ts, src) => {
    const a = down.get(code);
    if (!down.delete(code)) return;
    if (a && !held(a)) handlers.action(a, false, ts, src);
  };
  const onKey = (e, isDown) => {
    // Windows sends no keyup for the first Shift released while both are down; the last one's keyup (and every
    // later key event) reports Shift up, so any Shift still recorded as down was released
    if (!e.getModifierState('Shift')) for (const c of SHIFTS) if (c !== e.code) release(c, e.timeStamp, 'key');
    if (!isDown) {
      if (staleKeys.delete(e.code)) { e.preventDefault(); return; }
      if (down.has(e.code)) e.preventDefault();
      release(e.code, e.timeStamp, 'key');
      return;
    }
    if (staleKeys.has(e.code)) {
      if (e.repeat) { e.preventDefault(); return; }
      staleKeys.delete(e.code);
    }
    if (down.has(e.code)) {
      const curA = down.get(e.code);
      if (!handlers.wantsKeys || handlers.wantsKeys(curA, e)) e.preventDefault();
      return;
    }
    // Native Enter clicks on down and Space clicks on up. An activation can
    // move focus or close a menu before its repeats arrive on the table.
    let button;
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') {
      if (e.repeat) { e.preventDefault(); return; }
      button = handlers.buttonAction?.();
      if (button === 'native') return;
    }
    const a = button || which(e.code);
    if (!a) return;
    const wanted = !handlers.wantsKeys || handlers.wantsKeys(a, e);
    if (wanted) e.preventDefault();
    // a repeat for a key not yet down is a real press: Windows flags the second Shift's keydown as a repeat
    if (down.has(e.code) || !wanted) return;
    const first = !held(a);
    down.set(e.code, a);
    if (first) handlers.action(a, true, e.timeStamp, 'key');
  };
  const kd = (e) => onKey(e, true), ku = (e) => onKey(e, false);
  // W4-P-N03: reconcile active keyboard bindings after a keymap update; held flippers stay bound to their accepted side
  // until release/pause, while an orphaned manual plunge key cancels safely so releasing it never commits an unattended shot.
  const reconcileKeys = (src = 'rebind') => {
    const ts = performance.now();
    let cancelPlunge = false;
    for (const [c, a] of [...down]) {
      if (a !== 'plunge') continue;
      const launchFocused = handlers.buttonAction?.() === 'plunge' && (c === 'Space' || c === 'Enter' || c === 'NumpadEnter');
      if (!KEYS.plunge.includes(c) && !launchFocused) {
        down.delete(c);
        staleKeys.add(c);
        cancelPlunge = true;
      }
    }
    if (cancelPlunge && !held('plunge')) handlers.action('plunge', false, ts, src);
  };
  // focus lost, paused, or menu handoff: keyups/touchends may never arrive, so flush all owners and emit at most one release per action (W4-S2-01 / W4-S2-04)
  const releaseAll = (keepAction = null, src = 'blur') => {
    const ts = performance.now();
    staleKeys.clear();
    const was = new Set();
    for (const [c, a] of [...down]) if (a !== keepAction) { down.delete(c); if (a) was.add(a); }
    for (const o of touches.values()) if (!o.nudge && o.a !== keepAction) was.add(o.a);
    touches.clear();
    for (const a of mice.values()) if (a && !a.startsWith('nudge') && a !== keepAction) was.add(a);
    mice.clear();
    for (const a of PAD_HOLD) if (pad.prev[a] && a !== keepAction) was.add(a);
    syncPad();
    for (const a of was) handlers.action(a, false, ts, src);
    if (!keepAction && !was.has('plunge')) handlers.action('plunge', false, ts, src);
  };
  // W4-S2-04: clear active flipper side owners on tilt without emitting spurious releases; held keys stay suppressed until
  // keyup or a fresh non-repeat press, touches/mice clear, and held pad buttons enter carry via syncPad.
  const flushSides = () => {
    for (const [c, a] of [...down]) if (isSide(a)) { down.delete(c); staleKeys.add(c); }
    for (const [id, o] of [...touches]) if (!o.nudge && isSide(o.a)) touches.delete(id);
    for (const [id, a] of [...mice]) if (isSide(a)) mice.delete(id);
    syncPad();
  };
  const onBlur = () => releaseAll();
  const onFocus = () => syncPad();
  const onVis = () => { if (document.hidden) releaseAll(); else syncPad(); };
  window.addEventListener('keydown', kd);
  window.addEventListener('keyup', ku);
  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onVis);

  // touch on the table area (CD-WF4-02, CD-WF5-03, W5-S5-04, W4-S2-04):
  // - upper-table strip (top 28% of #table): single-tap L / U / R spatial nudge for one-handed accessibility
  // - lower-table & landscape wings: Frame-1 zero-delay flip; <=60 ms same-side 2-finger chord converts only
  //   contributing touches and fires directional nudgeL/nudgeR without dropping other side owners; >60 ms holds without duplicate flip
  const NUDGE_MS = TOUCH_ZONES.chordMs;
  const NUDGE_STRIP_H = TOUCH_ZONES.nudgeTop;
  const stripDir = (relX) => (relX < 1 / 3 ? 'nudgeL' : relX > 2 / 3 ? 'nudgeR' : 'nudgeU');
  // a press on a button that sits on the table (the first-game tips' Skip, inside #table since W5-S3-02) is the button's: it neither flips nor nudges
  const onButton = (e) => e.target !== target && !!(e.target && e.target.closest && e.target.closest('button'));
  const ts = (e) => {
    if (!handlers.touchActive || !handlers.touchActive()) return;
    if (onButton(e)) return;
    if (e.currentTarget !== target && (!handlers.wingsActive || !handlers.wingsActive() || (e.target.closest && e.target.closest('button')))) return;
    const r = target.getBoundingClientRect();
    for (const t of e.changedTouches) {
      const relX = r.width > 0 ? (t.clientX - r.left) / r.width : 0.5;
      const relY = r.height > 0 ? (t.clientY - r.top) / r.height : 0.5;
      if (e.currentTarget === target && relY >= 0 && relY < NUDGE_STRIP_H) {
        const dir = stripDir(relX);
        touches.set(t.identifier, { a: dir, at: e.timeStamp, nudge: true });
        handlers.action(dir, true, e.timeStamp, 'touch');
        continue;
      }
      const a = t.clientX < r.left + r.width / 2 ? 'flipL' : 'flipR';
      const same = [...touches.values()].filter((o) => o.a === a && !o.nudge);
      const contrib = same.filter((o) => e.timeStamp - o.at <= NUDGE_MS);
      if (contrib.length) {
        for (const o of contrib) o.nudge = true;
        touches.set(t.identifier, { a, at: e.timeStamp, nudge: true });
        if (!sideHeld(a)) handlers.action(a, false, e.timeStamp, 'touch');
        handlers.action(a === 'flipL' ? 'nudgeL' : 'nudgeR', true, e.timeStamp, 'touch');
      } else {
        const first = !sideHeld(a);
        touches.set(t.identifier, { a, at: e.timeStamp, nudge: false });
        if (first) handlers.action(a, true, e.timeStamp, 'touch');
      }
    }
    e.preventDefault();
  };
  const te = (e) => {
    if ((e.currentTarget !== target || onButton(e)) && ![...e.changedTouches].some((t) => touches.has(t.identifier))) return;   // a button's own touch
    for (const t of e.changedTouches) {
      const rec = touches.get(t.identifier);
      if (!rec) continue;
      touches.delete(t.identifier);
      if (!rec.nudge && !sideHeld(rec.a)) handlers.action(rec.a, false, e.timeStamp, 'touch');
    }
    if (e.cancelable) e.preventDefault();
  };
  for (const el of [target, ...wings]) {
    el.addEventListener('touchstart', ts, { passive: false });
    el.addEventListener('touchend', te, { passive: false });
    el.addEventListener('touchcancel', te, { passive: false });
  }

  // mouse on the table area: lower left/right half flips; upper strip (L/U/R) and middle-click nudge (W5-S5-04)
  target.addEventListener('contextmenu', (e) => e.preventDefault());
  target.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
  target.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || !handlers.touchActive || !handlers.touchActive()) return;
    if (onButton(e)) return;
    if (e.button === 1) {
      handlers.action('nudgeU', true, e.timeStamp, 'mouse');
      e.preventDefault();
      return;
    }
    if (e.button !== 0 && e.button !== 2) return;
    const r = target.getBoundingClientRect();
    const relX = r.width > 0 ? (e.clientX - r.left) / r.width : 0.5;
    const relY = r.height > 0 ? (e.clientY - r.top) / r.height : 0.5;
    if (relY >= 0 && relY < NUDGE_STRIP_H) {
      handlers.action(stripDir(relX), true, e.timeStamp, 'mouse');
      e.preventDefault();
      return;
    }
    const a = e.clientX < r.left + r.width / 2 ? 'flipL' : 'flipR';
    const first = !sideHeld(a);
    mice.set(e.pointerId, a);
    try { target.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    if (first) handlers.action(a, true, e.timeStamp, 'mouse');
    e.preventDefault();
  });
  const mouseUp = (e) => {
    const a = mice.get(e.pointerId);
    if (!a) return;
    mice.delete(e.pointerId);
    if (!sideHeld(a)) handlers.action(a, false, e.timeStamp, 'mouse');
  };
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) target.addEventListener(ev, mouseUp);

  // gamepad, polled from the main loop. In play: bumpers and hair-triggers (>0.12) flip, A or down on the pad plunges,
  // Y or the stick (0.60/0.35 Schmitt hysteresis) nudges. In a menu: D-pad/stick navigates, A presses, B goes back,
  // LB/RB and right stick scroll long panes.
  const STICK_ON = 0.60, STICK_OFF = 0.35, TRIG = 0.12, SCROLL_DEAD = 0.25;
  const isMenu = () => !!(handlers.menu && handlers.menuMode && handlers.menuMode());
  const activePad = () => {
    const list = navigator.getGamepads ? navigator.getGamepads() : null;
    if (!list) return null;
    for (let i = 0; i < list.length; i++) {
      const g = list[i];
      if (g && g.connected !== false) return { gp: g, key: `${g.index ?? i}:${g.id || ''}` };
    }
    return null;
  };
  const hyst = (k, val, neg) => {
    const mag = neg ? -val : val;
    pad.stick[k] = pad.stick[k] ? mag >= STICK_OFF : mag >= STICK_ON;
    return pad.stick[k];
  };
  const readPad = (gp) => {
    const b = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
    const trig = (i) => !!(gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > TRIG));
    const ax = (i) => (typeof gp.axes[i] === 'number' ? gp.axes[i] : 0);
    const sL = hyst('l', ax(0), true), sR = hyst('r', ax(0), false), sU = hyst('u', ax(1), true), sD = hyst('d', ax(1), false);
    return {
      b, ax, sL, sR, sU, sD,
      map: { flipL: b(4) || trig(6) || b(14), flipR: b(5) || trig(7) || b(15), plunge: b(0) || b(13), pause: b(9), nudgeU: b(3) || sU, nudgeL: sL, nudgeR: sR },
    };
  };
  const padNav = (r) => ({ up: r.b(12) || r.sU, down: r.b(13) || r.sD, left: r.b(14) || r.sL, right: r.b(15) || r.sR, ok: r.b(0), back: r.b(1), lb: r.b(4), rb: r.b(5) });
  // W4-P-N02: seed both gameplay carry and menu buttons/directions/scroll from the held controller on any mode/focus/device transition
  const seedPad = (cur, resetStick = false) => {
    pad.synced++;
    pad.inMenu = isMenu();
    pad.prev = {}; pad.carry = {}; pad.menu = {}; pad.scrollCarry = false;
    if (resetStick || !cur || cur.key !== pad.key) pad.stick = { l: false, r: false, u: false, d: false };
    pad.key = cur ? cur.key : null;
    if (!cur) return;
    const r = readPad(cur.gp);
    pad.carry = { ...r.map };
    pad.menu = padNav(r);
    pad.scrollCarry = Math.abs(r.ax(3)) > SCROLL_DEAD;
  };
  // W4-S2-02 / W4-S2-04: device disconnect or replacement emits explicit 'padLoss' (never ordinary 'pad' release) so held plunger draws cancel instead of firing, while another side owner keeps its flipper held
  const dropPad = (now) => {
    const lost = PAD_HOLD.filter((a) => pad.prev[a]);
    pad.synced++;
    pad.key = null; pad.inMenu = isMenu(); pad.prev = {}; pad.carry = {}; pad.menu = {}; pad.scrollCarry = false;
    pad.stick = { l: false, r: false, u: false, d: false };
    for (const a of lost) if (!isSide(a) || !sideHeld(a)) handlers.action(a, false, now, 'padLoss');
  };
  const onPadDisconnect = (e) => {
    if (pad.key === null) return;
    const g = e && e.gamepad;
    if (!g || `${g.index ?? 0}:${g.id || ''}` === pad.key || !activePad()) dropPad((e && e.timeStamp) || performance.now());
  };
  window.addEventListener('gamepaddisconnected', onPadDisconnect);
  const syncPad = () => seedPad(activePad());
  function pollPad(now) {
    const cur = activePad();
    if (!cur) {
      if (pad.key !== null || Object.keys(pad.prev).length) dropPad(now);
      else pad.inMenu = isMenu();
      return;
    }
    if (cur.key !== pad.key) {
      if (pad.key !== null) dropPad(now);
      seedPad(cur, true);
      return;
    }
    const inMenu = isMenu();
    if (inMenu !== pad.inMenu) {
      seedPad(cur);
      return;
    }
    const gen = pad.synced;
    const r = readPad(cur.gp);
    const { ax, map } = r;
    if (inMenu) {
      for (const [a, v] of Object.entries(map)) {
        if (a === 'pause') {
          if (pad.carry.pause) { if (!v) pad.carry.pause = false; pad.prev.pause = false; continue; }
          if (v !== !!pad.prev.pause) {
            pad.prev.pause = v;
            handlers.action('pause', v, now, 'pad');
            if (pad.synced !== gen || isMenu() !== inMenu) { seedPad(activePad()); return; }
          }
        } else {
          if (pad.carry[a] && !v) pad.carry[a] = false;
          pad.prev[a] = false;
        }
      }
      const nav = padNav(r);
      for (const [k, v] of Object.entries(nav)) {
        const fire = v && !pad.menu[k];
        pad.menu[k] = v;
        if (fire) {
          handlers.menu(k);
          if (pad.synced !== gen || isMenu() !== inMenu) { seedPad(activePad()); return; }
        }
      }
      const ry = ax(3);
      if (pad.scrollCarry) {
        if (Math.abs(ry) <= SCROLL_DEAD) pad.scrollCarry = false;
      } else if (handlers.menuScroll && Math.abs(ry) > SCROLL_DEAD) {
        handlers.menuScroll(ry * 14);
      }
      return;
    }
    pad.menu = {}; pad.scrollCarry = false;
    for (const [a, v] of Object.entries(map)) {
      if (pad.carry[a]) {
        if (!v) pad.carry[a] = false;
        pad.prev[a] = false;
        continue;
      }
      if (v !== !!pad.prev[a]) {
        const wasHeld = isSide(a) && sideHeld(a);
        pad.prev[a] = v;
        if (!isSide(a) || (v ? !wasHeld : !sideHeld(a))) {
          handlers.action(a, v, now, 'pad');
          if (pad.synced !== gen || isMenu() !== inMenu) { seedPad(activePad()); return; }
        }
      }
    }
  }
  return {
    pollPad,
    releaseAll,
    reconcileKeys,
    flushSides,
    syncPad,
    isDown: (code) => down.has(code),
    state: () => ({ keys: down.size, touches: touches.size, mice: mice.size, padPrev: { ...pad.prev }, held: { flipL: sideHeld('flipL'), flipR: sideHeld('flipR') } }),
    destroy() { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('blur', onBlur); window.removeEventListener('focus', onFocus); window.removeEventListener('gamepaddisconnected', onPadDisconnect); document.removeEventListener('visibilitychange', onVis); },
  };
}
