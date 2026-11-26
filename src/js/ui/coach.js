// First-game tips (S2-01): four short lines, one at a time, in play, at the moment each one matters. The words follow the
// input in use (keys, touch buttons, gamepad face buttons). Pure logic and text here; main.js owns the element, the
// settings flag (`tipsSeen`) and the sim facts it feeds in.

export const TIP_MAX_WORDS = 12;
export const KINDS = ['key', 'touch', 'pad'];

// the goal in one sentence: also at the top of Help and on the pause card
export const GOAL_LINE = 'Score big: light the Row, win four modes, reach the Valley of the Vapors.';

// the steps, in order. `until` is how the step ends besides the Skip button: 'launch' (the ball leaves the lane),
// 'flip' (the player flips), or a number of sim seconds (waiting is enough).
// the keys the tips name (Settings can change them: main.js calls setTipKeys)
let tipKeys = { plunge: 'Space', flip: 'Z or /' };
export const setTipKeys = (k) => { tipKeys = { ...tipKeys, ...k }; };
export const STEPS = [
  { id: 'plunge', until: 'launch', max: 40, text: { key: () => `Hold ${tipKeys.plunge}, then let go to launch.`, touch: 'Hold Launch, then let go to fire.', pad: 'Hold A, then let go to launch.' } },
  { id: 'flip', until: 'flip', max: 10, text: { key: () => `Press ${tipKeys.flip} to work the flippers.`, touch: 'Tap the left or right side to flip.', pad: 'Squeeze LB or RB to flip.' } },
  { id: 'goal', until: 6, text: { key: 'Light all eight bathhouses for Grand Soak.', touch: 'Light all eight bathhouses for Grand Soak.', pad: 'Light all eight bathhouses for Grand Soak.' } },
  { id: 'vapors', until: 6, text: { key: 'Roll into The Vapors to start a mode.', touch: 'Roll into The Vapors to start a mode.', pad: 'Roll into The Vapors to start a mode.' } },
];

export const tipText = (step, kind) => { const t = STEPS[step].text[kind] || STEPS[step].text.key; return typeof t === 'function' ? t() : t; };

/**
 * The coach. `host` gives it the page: show(text, id) / hide() / say(text) for the screen-reader line, and done(skipped)
 * when the last step ends or the player skips. Feed it poll({ t, lane, balls, ball }) every frame (t is sim time, so a
 * pause does not run the clock) and note('flip' | 'bathhouse' | 'vapors') when the player does the taught action.
 */
export function createCoach(host) {
  const c = { active: false, step: -1, stepId: null, kind: 'key', t0: 0, laneSince: null, startBall: 1, flipped: false, acted: false, modeStarted: false, text: '' };
  const enter = (i, t) => {
    c.step = i; c.stepId = STEPS[i].id; c.t0 = t; c.laneSince = null; c.flipped = false; c.acted = false; c.modeStarted = false;
    c.text = tipText(i, c.kind);
    host.show(c.text, STEPS[i].id); host.say(c.text);
  };
  c.start = (t = 0, ball = 1) => { if (c.active) return; c.active = true; c.startBall = ball; enter(0, t); };
  c.stop = () => { if (!c.active) return; c.active = false; c.step = -1; c.stepId = null; c.laneSince = null; c.modeStarted = false; host.hide(); };
  c.skip = () => { if (!c.active) return; c.stop(); host.done(true); };
  c.setKind = (kind) => {
    if (!KINDS.includes(kind) || kind === c.kind) return;
    c.kind = kind;
    if (c.active) { c.text = tipText(c.step, kind); host.show(c.text, STEPS[c.step].id); }
  };
  c.note = (what) => {
    if (!c.active) return;
    if (what === 'flip') c.flipped = true;
    else if (c.stepId === 'goal' && what === 'bathhouse') c.acted = true;
    else if (c.step > 0 && what === 'vapors') { c.modeStarted = true; if (c.stepId === 'vapors') c.acted = true; }
  };
  c.poll = ({ t, lane, balls, ball }) => {
    if (!c.active) return;
    const s = STEPS[c.step];
    // W2-S4-01: only a genuine new ball serve (ball > startBall, or legacy poll omitting ball) ends tips early;
    // an early Ball-1 ball save or kickback returning to the shooter lane preserves tips 2-4 and pauses their dwell timer.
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
