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
  { id: 'plunge', until: 'launch', max: 40, text: { key: () => `Hold ${tipKeys.plunge} to the gold mark to launch.`, touch: 'Hold Launch to the gold mark, then release to fire.', pad: 'Hold A to the gold mark, then release to launch.' } },
  { id: 'flip', until: 'flip', max: 10, text: { key: () => `Press ${tipKeys.flip} to work the flippers.`, touch: 'Tap the left or right side to flip.', pad: 'Squeeze LB or RB to flip.' } },
  { id: 'goal', until: 6, text: { key: 'Light all eight bathhouses for Grand Soak.', touch: 'Light all eight bathhouses for Grand Soak.', pad: 'Light all eight bathhouses for Grand Soak.' } },
  { id: 'vapors', until: 6, text: { key: 'Roll into The Vapors to start a mode.', touch: 'Roll into The Vapors to start a mode.', pad: 'Roll into The Vapors to start a mode.' } },
];

// W1-S4-03: event-triggered contextual onboarding ladder — survives early ball saves/drains and fires each one-line tip
// when its verb first matters during a newcomer's first game (top rollover, bathhouse hit, Vapors mode, outlane/near-drain, lock lit).
export const CONTEXT_TIPS = {
  lane: { until: 4.5, clearOn: 'flip', text: { key: () => `Tap ${tipKeys.flip} to shift lit S·P·A top lanes.`, touch: 'Tap either side to shift lit S·P·A top lanes.', pad: 'Tap LB or RB to shift lit S·P·A lanes.' } },
  row: { until: 4.5, clearOn: 'bathhouse', text: { key: 'Bathhouse lit: finish all eight for Grand Soak.', touch: 'Bathhouse lit: finish all eight for Grand Soak.', pad: 'Bathhouse lit: finish all eight for Grand Soak.' } },
  mode: { until: 4.5, clearOn: 'modeHit', text: { key: 'Mode live: shoot the flashing targets to win it.', touch: 'Mode live: shoot the flashing targets to win it.', pad: 'Mode live: shoot the flashing targets to win it.' } },
  nudge: { until: 4.5, clearOn: 'nudge', text: { key: () => `Tap ${tipKeys.nudge} to nudge; too many tilts.`, touch: 'Tap two fingers on one side to nudge.', pad: 'Flick the stick or press Y to nudge.' } },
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
  c.trigger = (id, t = 0, defer = false) => {
    if (!c.armed || c.skipped || !CONTEXT_TIPS[id] || c.shownIds.has(id)) return false;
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
  c.note = (what) => {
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
  c.poll = ({ t, lane, balls, ball, inMode = false }) => {
    if (!c.active) {
      if (c.armed && !c.skipped && c.pending.length && !lane && balls > 0) {
        const idx = c.pending.findIndex((id) => !c.shownIds.has(id) && (!inMode || id === 'mode'));
        if (idx >= 0) enterContext(c.pending.splice(idx, 1)[0], t);
      }
      return;
    }
    if (c.step < 0) {
      // Contextual event-triggered tip: survives saves, kickbacks and ball drains by pausing dwell while in shooter lane
      if (lane) { if (c.laneSince == null) c.laneSince = t; return; }
      if (c.laneSince != null) { c.t0 += Math.max(0, t - c.laneSince); c.laneSince = null; }
      const age = t - c.t0, ctx = CONTEXT_TIPS[c.stepId];
      if ((c.acted && age > 0.7) || age > ctx.until) {
        c.stop();
        if (c.pending.length && balls > 0) {
          const idx = c.pending.findIndex((id) => !c.shownIds.has(id) && (!inMode || id === 'mode'));
          if (idx >= 0) enterContext(c.pending.splice(idx, 1)[0], t);
        }
      }
      return;
    }
    const s = STEPS[c.step];
    // W2-S4-01 / W1-S4-03: Ball-1 saves/kickbacks preserve opening tips 2-4 and pause dwell. On a genuine Ball-2 serve,
    // the opening sequence hands off cleanly (done(false)), while `armed` stays true so contextual tips still fire on Balls 2-3.
    if (c.step > 0 && lane) {
      if (ball == null || ball > c.startBall) { c.step = STEPS.length; c.stop(); host.done(false); return; }
      if (c.laneSince == null) c.laneSince = t;
      return;
    }
    if (c.laneSince != null) { c.t0 += Math.max(0, t - c.laneSince); c.laneSince = null; }
    const age = t - c.t0;
    // Once a ball is in play and the player starts a mode, yield the top HUD to the mode callout instead of hiding it behind onboarding.
    if (c.modeStarted && age > 0.7) { c.step = STEPS.length; c.stop(); host.done(false); return; }
    let next = false;
    if (s.until === 'launch') next = (!lane && balls > 0 && age > 0.3) || age > s.max;
    else if (s.until === 'flip') next = (c.flipped && age > 0.7) || age > s.max;
    else next = (c.acted && age > 0.7) || age > s.until;
    if (!next) return;
    if (c.step + 1 >= STEPS.length) { c.stop(); host.done(false); return; }
    enter(c.step + 1, t);
  };
  return c;
}
