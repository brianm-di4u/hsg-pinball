// First-game tips (S2-01, W2-S4-01, W1-S4-03): short lines, one at a time, in play, at the moment each verb matters.
// The words follow the input in use (keys, touch buttons, gamepad face buttons). Pure logic and text here; main.js
// owns the element, the settings flag (`tipsSeen`) and the sim facts it feeds in.

export const TIP_MAX_WORDS = 12;
export const KINDS = ['key', 'touch', 'pad'];

// the goal in one sentence: also at the top of Help and on the pause card
export const GOAL_LINE = 'Score big: light the Row, win four modes, reach the Valley of the Vapors.';

// the keys the tips name (Settings can change them: main.js calls setTipKeys)
let tipKeys = { plunge: 'Space', flip: 'Z or /', nudge: 'X, . or ↑' };
export const setTipKeys = (k) => { tipKeys = { ...tipKeys, ...k }; };
export const STEPS = [
  { id: 'plunge', until: 'launch', text: { key: () => `Hold ${tipKeys.plunge}. Release at the gold mark.`, touch: 'Hold Launch. Release at the gold mark.', pad: 'Hold A. Release at the gold mark.' } },
  { id: 'flip', until: 'flip', max: 10, text: { key: () => `Press ${tipKeys.flip} to work the flippers.`, touch: 'Tap lower left or right to flip; top nudges.', pad: 'Squeeze LB or RB to flip.' } },
  { id: 'goal', until: 6, text: { key: 'Light all eight bathhouses for Grand Soak.', touch: 'Light all eight bathhouses for Grand Soak.', pad: 'Light all eight bathhouses for Grand Soak.' } },
  { id: 'vapors', until: 6, text: { key: 'Roll into The Vapors to start a mode.', touch: 'Roll into The Vapors to start a mode.', pad: 'Roll into The Vapors to start a mode.' } },
];

// W1-S4-03: event-triggered contextual onboarding ladder — survives early ball saves/drains and fires each one-line tip
// when its verb first matters during a newcomer's first game (top rollover, bathhouse hit, Vapors mode, outlane/near-drain, lock lit).
export const CONTEXT_TIPS = {
  lane: { until: 4.5, clearOn: 'flip', text: { key: () => `Tap ${tipKeys.flip} to shift lit S·P·A top lanes.`, touch: 'Tap lower left or right to shift S·P·A.', pad: 'Tap LB or RB to shift lit S·P·A lanes.' } },
  row: { until: 4.5, clearOn: 'bathhouse', text: { key: 'Bathhouse lit: finish all eight for Grand Soak.', touch: 'Bathhouse lit: finish all eight for Grand Soak.', pad: 'Bathhouse lit: finish all eight for Grand Soak.' } },
  mode: { until: 4.5, clearOn: 'modeHit', text: { key: 'Shoot lit targets to win the mode.', touch: 'Shoot lit targets to win the mode.', pad: 'Shoot lit targets to win the mode.' } },
  nudge: { until: 4.5, clearOn: 'nudge', text: { key: () => `Tap ${tipKeys.nudge} to nudge; too many tilts.`, touch: 'Tap top left, up, right or two fingers to nudge; repeats tilt.', pad: 'Flick the stick or press Y to nudge.' } },
  lock: { until: 5, clearOn: 'lock', text: { key: 'Lock lit: shoot the center Arlington alley.', touch: 'Lock lit: shoot the center Arlington alley.', pad: 'Lock lit: shoot the center Arlington alley.' } },
};

const readText = (spec, kind) => { const t = spec.text[kind] || spec.text.key; return typeof t === 'function' ? t() : t; };
export const tipText = (step, kind) => readText(STEPS[step], kind);
export const contextTipText = (id, kind) => readText(CONTEXT_TIPS[id], kind);

/**
 * The coach. `host` gives it the page: show(text, id) / hide() / say(text) for the screen-reader line, and done(skipped)
 * when the opening steps finish or the player skips. Feed it poll({ t, lane, balls, ball }) every frame (t is sim time, so a
 * pause does not run the clock), note(action) when the player performs a taught verb, and trigger(id, t) for contextual events.
 */
export function createCoach(host) {
  const c = {
    active: false, armed: false, skipped: false, step: -1, stepId: null, kind: 'key',
    t0: 0, laneSince: null, startBall: 1, flipped: false, acted: false, modeStarted: false, text: '',
    shownIds: new Set(), pending: [],
  };
  const enter = (i, t) => {
    c.active = true; c.step = i; c.stepId = STEPS[i].id; c.t0 = t; c.laneSince = null; c.flipped = false; c.acted = false; c.modeStarted = false;
    c.shownIds.add(STEPS[i].id);
    if (STEPS[i].id === 'goal') c.shownIds.add('row');
    if (STEPS[i].id === 'vapors') c.shownIds.add('mode');
    c.text = tipText(i, c.kind);
    host.show(c.text, STEPS[i].id); host.say(c.text);
  };
  const enterContext = (id, t) => {
    c.active = true; c.step = -1; c.stepId = id; c.t0 = t; c.laneSince = null; c.flipped = false; c.acted = false; c.modeStarted = false;
    c.shownIds.add(id);
    c.text = contextTipText(id, c.kind);
    host.show(c.text, id); host.say(c.text);
  };
  c.start = (t = 0, ball = 1) => {
    if (c.active) return;
    c.armed = true; c.skipped = false; c.shownIds.clear(); c.pending.length = 0;
    c.startBall = ball;
    enter(0, t);
  };
  c.stop = () => {
    if (!c.active) return;
    c.active = false; c.step = -1; c.stepId = null; c.laneSince = null; c.modeStarted = false;
    host.hide();
  };
  c.disarm = () => { c.armed = false; c.pending.length = 0; c.stop(); };
  c.skip = () => {
    if (!c.active && !c.armed) return;
    c.skipped = true; c.armed = false; c.pending.length = 0;
    c.stop();
    host.done(true);
  };
  c.setKind = (kind) => {
    if (!KINDS.includes(kind) || kind === c.kind) return;
    c.kind = kind;
    if (c.active) {
      c.text = c.step >= 0 ? tipText(c.step, kind) : contextTipText(c.stepId, kind);
      host.show(c.text, c.stepId);
    }
  };
  const dropPending = (id) => { const idx = c.pending.indexOf(id); if (idx >= 0) c.pending.splice(idx, 1); };
  const canShow = (id, inMode, lockReady) => !c.shownIds.has(id) && (!inMode || id === 'mode') && (id !== 'lock' || (lockReady && !inMode));
  const popNext = (t, inMode, lockReady) => {
    const idx = c.pending.findIndex((id) => canShow(id, inMode, lockReady));
    if (idx >= 0) enterContext(c.pending.splice(idx, 1)[0], t);
  };
  c.trigger = (id, t = 0, defer = false, lockReady = true) => {
    if (!c.armed || c.skipped || !CONTEXT_TIPS[id] || c.shownIds.has(id)) return false;
    if (id === 'lock' && !lockReady) { dropPending('lock'); return false; }
    if (c.active || defer) {
      if (c.active && c.step >= 0) {
        if (id === 'row' && c.stepId === 'goal') { c.shownIds.add('row'); c.note('bathhouse'); return false; }
        if (id === 'mode' && c.stepId === 'vapors') { c.shownIds.add('mode'); c.note('vapors'); return false; }
      }
      if (!c.pending.includes(id)) c.pending.push(id);
      return true;
    }
    enterContext(id, t);
    return true;
  };
  c.note = (what, lockReady = true) => {
    if (what === 'lock' && !lockReady) {
      dropPending('lock');
      if (c.active && c.step < 0 && c.stepId === 'lock') c.stop();
    }
    if (!c.active) return;
    if (c.step >= 0) {
      if (what === 'flip') c.flipped = true;
      else if (c.stepId === 'goal' && what === 'bathhouse') c.acted = true;
      else if (c.step > 0 && what === 'vapors') { c.modeStarted = true; if (c.stepId === 'vapors') c.acted = true; }
      return;
    }
    const ctx = CONTEXT_TIPS[c.stepId];
    if (ctx && what === ctx.clearOn) c.acted = true;
  };
  c.poll = ({ t, lane, balls, ball, inMode = false, lockReady = true, busy = false, manual, returned }) => {
    const inLane = !!(lane || manual);
    if (!lockReady) dropPending('lock');
    if (!c.active) {
      if (c.armed && !c.skipped && c.pending.length && !inLane && balls > 0 && !busy) popNext(t, inMode, lockReady);
      return;
    }
    if (c.step < 0) {
      if (c.stepId === 'lock' && (!lockReady || inMode)) {
        c.stop();
        if (c.armed && !c.skipped && c.pending.length && !inLane && balls > 0 && !busy) popNext(t, inMode, lockReady);
        return;
      }
      // Contextual event-triggered tip: survives saves, kickbacks and ball drains by pausing dwell while in shooter lane
      if (inLane) { if (c.laneSince == null) c.laneSince = t; return; }
      if (c.laneSince != null) { c.t0 += Math.max(0, t - c.laneSince); c.laneSince = null; }
      const age = t - c.t0, ctx = CONTEXT_TIPS[c.stepId];
      if ((c.acted && age > 0.7) || age > ctx.until) {
        c.stop();
        if (c.pending.length && balls > 0 && !busy) popNext(t, inMode, lockReady);
      }
      return;
    }
    const s = STEPS[c.step];
    // W2-S4-01 / W1-S4-03 / W2-S4-02: Ball-1 saves/kickbacks (returned balls) preserve opening tips 2-4 and pause dwell;
    // any subsequent manual serve (Ball 2+ or Extra Ball) hands off cleanly (done(false)) while `armed` stays true for contextual tips.
    if (c.step > 0 && inLane) {
      if (manual === true || returned === false || ball == null || ball > c.startBall) { c.step = STEPS.length; c.stop(); host.done(false); return; }
      if (c.laneSince == null) c.laneSince = t;
      return;
    }
    if (c.laneSince != null) { c.t0 += Math.max(0, t - c.laneSince); c.laneSince = null; }
    const age = t - c.t0;
    // Once a ball is in play and the player starts a mode, yield the top HUD to the mode callout instead of hiding it behind onboarding.
    if (c.modeStarted && age > 0.7) { c.step = STEPS.length; c.stop(); host.done(false); return; }
    let next = false;
    if (s.until === 'launch') next = !inLane && balls > 0 && age > 0.3;
    else if (s.until === 'flip') next = (c.flipped && age > 0.7) || age > s.max;
    else next = (c.acted && age > 0.7) || age > s.until;
    if (!next) return;
    if (c.step + 1 >= STEPS.length) { c.stop(); host.done(false); return; }
    enter(c.step + 1, t);
  };
  return c;
}
