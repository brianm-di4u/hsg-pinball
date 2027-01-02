// The 3D table (three.js r186, window.THREE from vendor/three-r186.min.js). Renderer setup follows
// hsg-property-game board3d.js (Neutral tone mapping, soft shadows, PMREM environment, software-GL probe, frame
// watchdog) and the post chain follows hsg-football post3d.js (HDR target, bloom with a high threshold so only lamps
// glow). Geometry for walls, ramp and wire is generated from the physics table so the picture always matches play.
import { K, BALL_R, LAYER } from '../sim/physics.js';
import { valleyCollectArmed, multiballRescueActive } from '../sim/rules.js';
import { paintPlayfield, paintLabels, paintPullScale, PULL_SCALE, DISPLAY_FONT, SANS_FONT } from './playfield.js';
import { allLabels, labelScale, LABEL_MIN_PX, NAME_TAG, nameTagLayout, nameFlashAt } from '../sim/labels.js';
import { chaseStates, chasePath, CHASE, thermal, springHeat, POOL_WARM, rowWanted, rowLiveMask, rowOpenHintMask, ROW_HINT_TAG, VALLEY_COLLECT_RING, RESCUE_MARK } from '../sim/lamps.js';
import { CX, BATHHOUSES, VAP } from '../sim/table-spa-city.js';
import { pathZ, wireBrackets, rolloverWires, HOOD, GATE, gateMount, gateOpen, rampPosts, TOYS, towerDrops, flanges, wireTies, entryPosts, ENTRY, rampMouth, rampFloorStrip, APRON, apronParts, drainDropZ, LIP, LOCK_LAMP, PLUNGER, plungerSpan, KICKER, KICK_SOCKET, kickerAt, ROW_CURB, rowCurbs, TOWER_ROCK, ARL_TERRACE, BUMPER_COLLAR, collarEdge, CAP_EMBLEMS, CAP_COMPACT_PX, CAP_STYLE, drawCapEmblem, trailOutline, switchCenters, visualOrigin, arbitrateAccents } from './hardware.js';
import { FOV, AIM, pitchFor, cameraFor } from './camera.js';
import { mulberry32 } from '../sim/rng.js';
import { snapOut, snapFade, SPINNER_PENDULUM, spinnerStep, PLUNGER_ANIM, plungerCancelPull, SAUCER_ANIM, activeKickPrep, ROW_PAD, exposedReturn, returnArcs, GLASS_CORNERS, glassCornerLayers, makeNearRails, impactSpec } from './view2d.js';
import { probeGL, requiredModels } from './view3d-meta.js';

export const SPARK_MAX = 48;   // W4-S3-02: pooled single-draw-call burst spark cap (zero per-frame allocations, off under reduced motion)

// flashers: point lights that flare on big hits (they cost every lit pixel). glow (S4-22): one additive sprite that flares in the same
// place instead, which costs a few pixels and no lighting; the medium tier, the phone tier, has it where it had no flash at all.
// The governor steps medium down to low, which has the glow too (W2-P-N01: it had neither, so a big hit on Low gave no flash).
// pf, lbl: the pixels a mm of the painting and of the lettering over it (W3-S4-03: the painting was 3.7 on high, three times the picture it is made of,
// and 2.2 on medium; the lettering was 3). cube: how many frames the ball's reflection stands when the lights do not change (20 on high and for ever on medium before).
const TIERS = {
  high: { ratio: 2, msaa: 4, shadow: 2048, bloom: 1, pf: 2, lbl: 2, steam: 220, gi: 4, flashers: 2, glow: 0, cube: 120 },
  medium: { ratio: 1.5, msaa: 0, shadow: 1024, bloom: 0.5, pf: 2, lbl: 1.8, steam: 120, gi: 2, flashers: 0, glow: 1, cube: 120 },   // glow was 0
  low: { ratio: 0.75, msaa: 0, shadow: 0, bloom: 0, pf: 1.6, lbl: 1.3, steam: 24, gi: 0, flashers: 0, glow: 1, cube: 0 },   // glow was 0 (W2-P-N01)
};
/** W3-P-N01: single-pixel-basis postprocessing target & bloom mip dimensions for a CSS canvas (w, h), devicePixelRatio and tier. */
export function postTargetSizes(w, h, dpr, tier = 'high') {
  const q = TIERS[tier] || TIERS.high, ratio = Math.min(dpr || 1, q.ratio);
  const drawW = Math.max(1, Math.floor(w * ratio)), drawH = Math.max(1, Math.floor(h * ratio));
  if (!q.bloom) return { tier, ratio, draw: [drawW, drawH], rt: null, bloom: null, bright: null, mips: [] };
  const bw = Math.max(1, Math.round(drawW * q.bloom)), bh = Math.max(1, Math.round(drawH * q.bloom));
  const mips = [];
  let mw = Math.round(bw / 2), mh = Math.round(bh / 2);
  const bright = [mw, mh];
  for (let i = 0; i < 5; i++) { mips.push([mw, mh]); mw = Math.round(mw / 2); mh = Math.round(mh / 2); }
  return { tier, ratio, draw: [drawW, drawH], rt: [drawW, drawH], bloom: [bw, bh], bright, mips };
}

// Low draws without the room's reflection (scene.environment), and a metal (metalness near 1) with nothing to mirror draws black: rails,
// wireforms, guides and posts went to dark shapes on the dark floor (W2-P-N01). On Low each metal of `at` or more is a brushed finish
// instead, `metalness`, its colour lifted `lift` in lightness (sRGB) toward its own light silver or brass. Every other tier keeps the metals as built.
export const LOW_METAL = { at: 0.5, metalness: 0.3, lift: 0.14, max: 0.9 };
// W3-S2-05: the table's light in one table, for whoever tunes it. Every number the exposure, the room's reflection, the three lights, the GI fill,
// the flashers and their glow, the bloom, the inserts' gain, the slings' glow and the moods use is read from here (they were written inline in
// applyLights, buildPost and draw, at these same values). BLOOM, LAMP_GAIN and SLING_GLOW below are its own entries under their older names.
//   exposure: the tone mapping's; env: the room reflection's strength (scene.environmentIntensity), dimmed with the mood
//   hemi: sky and ground colour, its strength, `low` on Low (which has no room reflection); key: the light from the player's side; rim: the cool back light
//   gi: the fill lights over the table, `at` (table mm) `h` up; High has all four, Medium the first two, each `intensity` * 4 / count * `share`;
//       a pop bumper's hit lifts them `pulse` times for `pulseS` s
//   flasher: the point lights on big hits (High) and the glow sprite that stands in for them (Medium, Low): per kind of event its length `s`,
//       the light's peak and the glow's opacity; the light `h` mm up, the glow `glowH`
//   bloom (W3-S2-02, wf-2 CONTRACT tier 4): tighter and a little higher, so the lit shots are its peaks and it no longer spreads a wide haze
//       (it was strength 0.62, radius 0.42, threshold 1.18, just over an idle arrow's old 1.115)
//   lamp: the inserts' brightness rides in their instance colour, drawn without tone mapping: with bloom (High, Medium) a lit insert is HDR,
//       `floor` + v * `shot` (`row` for the Row's inserts, `wizard` for its star) and the bloom spreads it; without bloom (Low) the frame is 8-bit
//       and anything over 1 clips, so an idle and a lit arrow looked alike there. Without bloom the gain is `ldr`: idle to lit, all under 1.
//       W2-S1-01: a lit Row insert is 1.8 (1.5 before), so a house that is done reads beside its own windows; an idle arrow (lamps.js IDLE_ARROW) is 0.45.
//   sling (W3-S2-02): a slingshot's plastic is calm at rest, a quiet area of the table (it glowed at 0.25), and flares by `kick` when it kicks
//   mood: each multiball (`mb`) and mode (`mode`) tints the sky light [colour, share of the lights' strength, key colour, lift], over `fadeS` s,
//       never strobing; a mood without a key colour keeps the key's own; `lift` is added to the share while the mood's painting opens at its
//       reveal strength (MODE_ART.reveal), easing out with it as the painting settles to its floor
//   W6-S4-02 (CD-WF6-09, CD-WF6-18): the Valley of the Vapors is the climax, so it is no longer the darkest light of the game (it was 0.35, under
//       every mode and multiball): a gold key (between the key's steam white and WF-2's #FFD877 gold) under its violet sky at 0.9, 1.05 while its
//       painting opens over the field, and its lit shot arrows at `valleyArrow` times their gain (lamp.valleyArrow), so they stand as far over
//       the brighter field as in open play. Measured on the play probe's play-wizard frame (desktop High, phone Medium): 0.8 and 0.9 without the
//       lift left the field under open play's while the painting opens; a lift of 0.3 put the lit arrows under their open-play ratio. The 0.22
//       medallion floor (MODE_ART.multi), the 1.25 bloom threshold and the wizard's music are unchanged
// Upstream, not ours (CD-WF3-06): on phones whose browser draws through ANGLE's Direct3D 11 back end, the shader compiler may log warning X4122
// ("sum of 0.996094 and -2.98545e-017 cannot be represented accurately in double precision") for a constant three.js r186 folds into its shaders.
// It changes no pixel, UnrealBloomPass already rounds its sizes, and no probe or test fails on it; nothing here works round it.
export const LIGHTING_SPEC = {
  exposure: 1.0,
  env: 0.32,
  hemi: { sky: '#9fb4ff', ground: '#3a2418', intensity: 0.42, low: 0.85 },
  key: { color: '#ffe6c4', intensity: 1.35 },
  rim: { color: '#8fb0ff', intensity: 0.25 },
  gi: { color: '#ffcf88', intensity: 2200, distance: 560, decay: 2, h: 110, at: [[60, 300], [420, 300], [150, 900], [330, 900]], share: 0.6, pulse: 1.25, pulseS: 0.06 },
  flasher: { color: '#ffb070', distance: 260, decay: 2, h: 70, glowH: 60, hit: { s: 0.2, light: 9000, glow: 0.85 }, big: { s: 0.26, light: 12000, glow: 0.95 }, search: { s: 0.16, light: 6500, glow: 0.65 } },
  bloom: { strength: 0.48, radius: 0.3, threshold: 1.25 },
  lamp: { floor: 0.1, shot: 2.9, row: 1.8, wizard: 1.5, ldr: [0.08, 0.95], valleyArrow: 2 },
  sling: { rest: 0.12, kick: 2.2 },
  mood: {
    fadeS: 0.6,
    mb: { valley: ['#b48cff', 0.9, '#ffdc94', 0.15], soak: ['#5fe8d0', 0.55], arlington: ['#ffc860', 0.55] },
    mode: { soak: ['#8fe6d6', 0.75], derby: ['#ffc070', 0.75], raid: ['#ff8a8a', 0.65], tower: ['#9cc8ff', 0.75], tub: ['#7fe0e8', 0.75], coaster: ['#ff9ad6', 0.75] },
  },
};
export const LAMP_GAIN = LIGHTING_SPEC.lamp;
export const BLOOM = LIGHTING_SPEC.bloom;
export const SLING_GLOW = LIGHTING_SPEC.sling;
// The lettering painted on the toys (the bats' name, the bumpers' 143°F, marquee, apron, name flash) is in the game's display face, Rokkitt Bold (CD-WF0-03 / W5-S2-02), paired with one geometric sans stack.
export const DISPLAY = DISPLAY_FONT;
// A flipper's body is the bat less this all round (mm): its crimson rubber stands that far out of it (toys.py FLIP_PROUD, W3-S1-01).
export const FLIP_INSET = 1.7;
// Each Thermal Springs bumper's cap has a sign of its own round the shared 143°F (W3-S1-04 / W3-S5-07), the first bumper the first.
export { CAP_EMBLEMS };
// W3-S3-16 (CD-WF3-05): what the game adds to a toy's materials, which art-src/blender/toys.py authors (base colour and opacity, metal, roughness,
// each toy's chrome): only what a GLB cannot carry. map/emissiveMap name a picture the game paints (makeDecals), emissive is a colour or 'own'
// (the part's own colour), glow puts the part in the shared shimmer, envMapIntensity is how much of the room it reflects. A row is a material's
// name, or "<model> <name>" for one toy's own (applied after the name's row).
export const TOY_FINISH = {
  glass_lit: { emissive: '#ffc46a', emissiveIntensity: 0.9, glow: 1 },
  neon_turquoise: { emissive: 'own', emissiveIntensity: 1.5, glow: 1 },
  neon_coral: { emissive: 'own', emissiveIntensity: 1.5, glow: 1 },
  bumper_body: { emissive: '#3fe0c5', emissiveIntensity: 0.35 },   // toys.py's translucent spring-water teal, lit from inside
  bumper_cap: { map: 'cap', envMapIntensity: 0.3 },
  bumper_base: { envMapIntensity: 0.2 },
  sign_panel: { map: 'sign', emissiveMap: 'sign', emissive: '#ffffff', emissiveIntensity: 0.85, glow: 1 },
  spinner_plate: { map: 'spinner', envMapIntensity: 0.2 },
  flipper_body: { map: 'flipper' },
  chrome: { envMapIntensity: 0.45 },   // toys.py's chrome is metal 1 (glTF's default), roughness 0.12
  'bumper chrome': { envMapIntensity: 0.2 },   // toys.py's OWN_FINISH: brushed, roughness 0.45
  'spinner chrome': { envMapIntensity: 0.2 },   // toys.py's OWN_FINISH: brushed, roughness 0.5
};
export const GLOW_MOD = { mid: 0.88, amp: 0.12, rate: 3 };
export function applyToyFinish(m, model, { finish = TOY_FINISH, decals = null, glow = null, color = null } = {}) {
  let hasGlow = false;
  for (const row of [finish[m.name], finish[model + ' ' + m.name]]) if (row) for (const [k, v] of Object.entries(row)) {
    if (k === 'glow') hasGlow = true;
    else if (k === 'map' || k === 'emissiveMap') { if (decals) m[k] = decals[v]; }
    else if (k === 'emissive') m.emissive = v === 'own' ? (m.color && m.color.clone ? m.color.clone() : m.color) : (color ? color(v) : v);
    else if (k === 'color') { if (m.color && m.color.set) m.color.set(v); else m.color = v; }
    else m[k] = v;
  }
  if (hasGlow && glow && !glow.some((e) => e.m === m)) glow.push(Object.freeze({ m, base: m.emissiveIntensity }));
  return m;
}
export function stepToyGlow(glow, t, reduced = false) {
  const { mid, amp, rate } = GLOW_MOD;
  for (const e of glow) {
    const m = e.m;
    if (m && m.name && /glass_lit|neon|sign/.test(m.name)) m.emissiveIntensity = e.base * (mid + amp * (reduced ? 0 : Math.sin(t * rate + m.id)));
  }
}
// A ball's contact shadow (W3-S2-01, W2-S1-11): on the floor a tight dark centered contact collar (`field`, `size` * BALL_R, `offset` mm) so the
// chrome ball keeps crisp dark-edge separation over bright water, ramp and bloom; on the solid ramp a soft centered collar (`ramp`); on the wire
// ramp there is nothing under the ball between its two rails, so the shadow lies on the floor below, `wire.at` faded with height (1 - z / `wire.fade`,
// at least `wire.least` of it).
export const BALL_SHADOW = { field: 0.72, ramp: 0.25, size: 2.2, offset: [1.5, 1.5], wire: { at: 0.55, fade: 110, least: 0.18 } };

// The quality governor (S6-08): it watches the frame time and steps the tier down when the median of the last 60 frames is slow
// (twice running), and says so when even Low is too slow. It now also steps back up: when the frames have held at 18 ms or
// better (a steady 55 fps) for 10 s, one tier at a time, but only to the tier it fell from this session, and only once: a tier it
// fell from a second time stays given up. (The council asked for 12 ms; a 60 Hz screen never shows a frame under 16.7 ms, so
// 12 ms would never come.) Pure data and logic, no DOM: the tests drive it with frame times.
// W6-S6-01 (round 4): a frame interval on a 60 Hz screen is 16.7 or 33.3 ms, so the median of a window is 16.7 ms whenever more than half
// the frames make the vsync (anything over ~40 fps), and "steady" was not what it measured. Steady is now the window's mean (vsync cannot
// round it away: 45 fps reads 22 ms). And a tier it fell from is climbed back to only when the frames show room for it: the median interval
// that tier was left at (its measured cost, `cost`) is scaled by how much lighter the page's own work per frame (`work`, the view's draw in
// ms, which no vsync rounds) now is than in the first full window after the fall (`ref`), and that must come in at fastMs. Under the same
// load the answer is no; once the load lifts, yes. A call with no work time has no evidence of room, so it does not climb back to a tier it
// fell from. givenUp() names the tier the last step gave up (fell from a second time), so the view can keep it given up on later visits.
export const GOV = { frames: 60, slowMs: 24, tooSlowMs: 50, fastMs: 18, fastSecs: 10, provenSecs: 20 };   // provenSecs: a tier held this long after stepping up is not given up for one stall   // before S6-08 there was no fastMs or fastSecs: it only stepped down
export const TIER_ORDER = ['low', 'medium', 'high'];
export function createGovernor() {
  let frames = [], works = [], slowRuns = 0, fastFor = 0, limit = -1, upTo = null, sinceUp = 0, gave = null;   // limit: the highest tier (by place in TIER_ORDER) it may step up to
  const cost = {}, ref = {};   // W6-S6-01: cost[tier] the median interval (s) it was left at; ref[tier] the median work (ms) of its first full window after a fall to it
  const rank = (n) => TIER_ORDER.indexOf(n);
  const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
  const room = (tier) => {   // W6-S6-01: may it climb from `tier` to the one above, as far as the measured cost of that tier says?
    const c = cost[TIER_ORDER[rank(tier) + 1]];
    if (c == null) return true;   // never left this session (a start below the device's top): the steady frames decide
    if (!ref[tier] || works.length < GOV.frames) return false;   // no work times: no evidence of room
    return c * (median(works) / ref[tier]) <= GOV.fastMs / 1000;
  };
  return {
    /** The most it may step up to is this tier (the start tier of a device that was started low on purpose). */
    allowUpTo(name) { limit = Math.max(limit, rank(name)); },
    /** A frame took dt seconds at this tier, the view's own work in it `work` ms (optional): 'down', 'up', 'toolow' or null. */
    push(dt, tier, canUp = true, work) {
      if (!(dt > 0 && dt < 0.2)) return null;
      if (upTo && (sinceUp += dt) > GOV.provenSecs) upTo = null;
      frames.push(dt); if (frames.length > GOV.frames) frames.shift();
      if (work >= 0) { works.push(work); if (works.length > GOV.frames) works.shift(); }
      if (frames.length < GOV.frames) return null;
      if (ref[tier] === null && works.length >= GOV.frames) ref[tier] = Math.max(median(works), 1e-3);   // the first full window after the fall
      const med = median(frames);
      if (med > GOV.slowMs / 1000 && tier !== 'low') {
        fastFor = 0;
        if (++slowRuns <= 1) return null;
        slowRuns = 0; frames = []; works = [];
        gave = null;
        if (tier === upTo) { limit = rank(tier) - 1; gave = tier; }   // it went back up and fell again: that tier is given up
        else limit = Math.max(limit, rank(tier));
        upTo = null;
        cost[tier] = med; ref[TIER_ORDER[rank(tier) - 1]] = null;
        return 'down';
      }
      if (med > GOV.tooSlowMs / 1000 && tier === 'low') { fastFor = 0; if (++slowRuns > 2) { slowRuns = 0; frames = []; works = []; return 'toolow'; } return null; }
      slowRuns = 0;
      const mean = frames.reduce((a, b) => a + b, 0) / frames.length;
      fastFor = mean <= GOV.fastMs / 1000 ? fastFor + dt : 0;
      if (canUp && fastFor >= GOV.fastSecs && rank(tier) < limit && room(tier)) { fastFor = 0; frames = []; works = []; gave = null; upTo = TIER_ORDER[rank(tier) + 1]; sinceUp = 0; return 'up'; }
      return null;
    },
    /** The tier the last step gave up (it fell from it a second time), else null. */
    givenUp() { return gave; },
    /** For tests: the highest tier it may climb to, and what it measured. */
    info() { return { limit: TIER_ORDER[limit] || null, cost: { ...cost }, ref: { ...ref }, upTo }; },
    /** The tier was changed from outside (Settings): start counting again. */
    settle() { frames = []; works = []; slowRuns = 0; fastFor = 0; upTo = null; gave = null; },
  };
}

// Ball highlight (S1-11 / W4-S3-03): a rim glow round the ball (warmer threat priority on the lowest-Y multiball),
// a 6-sample world-position ring-buffer trail that never clips through walls, and a darkening of the lower playfield's painting.
export const HIGHLIGHT = {
  rim: 0.55,            // opacity of the rim glow
  rimSingle: '#fff1d0', // single-ball warm rim
  rimThreat: '#ffd080', // lowest exposed return
  rimUpper: '#cfe4ff',  // upper active multiball rim
  trailGhosts: 6,       // 6-sample per-ball world-position ring buffer (cleared on spawn/saucer capture)
  trailStep: 0.006,     // kept for reference; trails read actual world-position history
  trailMin: 400,        // mm/s below which there is no trail
  trailFull: 3000,      // mm/s at which the trail is at full strength
  trailOpacity: 0.34,
  floorDark: 0.40,      // how far the painting darkens at the foot of the table (0 = not at all)
  floorTo: 0.6,         // the darkening fades out by this fraction of the table's height
};
// W4-S3-03: tighten dense Vapors/mode-arc & cluster insert halos from 2.05x to 1.55x to eliminate additive white-out
export const HALO_SCALE = { base: 2.05, dense: 1.55 };
export const LIT_RIM = { innerKey: [1.06, 1.2], rim: [1.2, 1.5], outerKey: [1.5, 1.64], keyColor: '#0b0a12', rimColor: '#ffffff', opacity: 0.94, renderOrder: 1.2 };
const DENSE_HALO_GROUPS = new Set(['modes', 'row', 'locks', 'tower', 'fifth', 'temp']);
const DENSE_HALO_NAMES = new Set(['arrowVapors', 'extraBall', 'grandSoak', 'wizard']);

// Ambient life (S4-08): the lake ripples (two layers of light that drift slowly past each other over the pool, drawn in code: still under
// reduced motion, gone on the Low tier) and the steam follows the heat of the springs, thicker and more of it as they warm to 143 F. The
// steam was a flat opacity of 0.06 (0.11 while boiling). Reverse any of it here.
export const AMBIENT = {
  lake: { x0: 110, x1: 440, y0: 790, y1: 1060, opacity: 0.1, color: '#b9dcff', layers: [{ repeat: [2, 1.6], speed: [0.010, 0.006] }, { repeat: [3, 2.4], speed: [-0.007, 0.004] }] },   // the pool's rectangle (mm), the light's strength, and each layer's tiling and drift (texture widths a second)
  steam: { cold: 0.05, hot: 0.095, boil: 0.11, countCold: 0.55 },   // opacity at 100 F, at 143 F and while boiling; the share of the particles shown at 100 F (all of them when hot)
};

// The bathhouse name that floats by the bank when a target is hit (S4-11): the painted plates are a few pixels tall on a
// phone, so the hit says which house it was in type that can be read. Seconds in, held and out; the type's height on screen.
// W2-S4-05 (CD-WF0-11): the plaque is as wide as its name and `pad` px each side of it (it was a 4:1 plaque for every name), it is held
// 0.55 s (0.9), and it keeps off the Arlington, its lock and Reserve Street. W6-S4-01: it stands in its bank's band with the live name tags
// (labels.js TAG_BANDS, nameFlashAt): a left-bank name above its bank on the line y 735, from x 90 (it was from x 14, inside the Central Avenue
// orbit lane and over the THERMAL SPRINGS plate) to the Arlington's side; a right-bank name under its bank on y 600, below Reserve Street's arrow.
// Centred on its house where the band lets it, and drawn smaller where it is wider than the band (tools/check-layout.mjs: its type 9 px or more).
// While it is up, its own house's tag is hidden (nameTags), so the name is never shown twice.
export const NAME_FLASH = { inS: 0.08, holdS: 0.55, outS: 0.4, px: 15, lift: 30, rise: 14, pad: 16 };
// W6-S4-01: the draw order of the balls, their rims (+0.5) and trails (+0.5): after the name tags (5) and the hit flash (6), so no plaque covers a ball
export const BALL_OVER = 7;

// Mode art (S4-02): the game's own paintings fade into the lower playfield for the length of a mode (a feathered square,
// drawn under the lettering and the lamps), the Mountain Tower grows with its level and the Arlington's windows light one
// by one with each lock. The paintings and the models are the ones the game already ships. Reverse any of it here.
export const MODE_ART = {
  map: { soak: 'pf-row', derby: 'pf-derby', raid: 'pf-raid', tower: 'pf-mountain', tub: 'pf-tub', coaster: 'pf-coaster', valley: 'pf-mountain' },   // W1-S1-11 (CD-WF1-07, OQ-WF1-02): palm-free pf-mountain for valley/tower, pf-row for soak/Grand Soak
  at: [254, 345], size: 300,   // where it lies on the table (mm) and how wide
  fadeS: 0.9,                  // how long a fade in or out takes
  // W2-S1-02 (CD-WF2-02): the painting lies in the floor's own light (the mood of the mode and the darker foot of the table, uPfDark), inside a
  // dark gilded medallion `ring` mm across, with a darker rest under the 2X-5X and mode inserts. It is `reveal` strong for the mode's opening
  // (its fade and `introS` more), then settles over `settleS` to `steady` (`multi` in a multiball); under reduced motion it is steady from the
  // start. It was an unlit picture at 0.5 for the whole mode. `mood`: how much of the mood's dimming the painting takes (1 = all of it);
  // `rest`: how dark the rest under the inserts is, and its radius in insert sizes; `frame`: the ring's strength.
  reveal: 0.48, introS: 1.2, settleS: 0.6, steady: 0.3, multi: 0.22, mood: 0.5, ring: 250, frame: 0.9, rest: [0.6, 2.4],
  towerDeck: [0.82, 0.88, 0.94, 1],                               // the size of the tower's deck, by level 0 to 3 (its mast rises a section a level: towerDrops)
  towerBeacon: [0, 0.25, 0.6, 2.4],                               // the light of the beacon on its antenna
  towerCrown: [0, 0.28, 0.58, 0.95],                              // W1-S5-03: overhead summit crown/deck glow by level 0 to 3
  towerCrownSize: [0.6, 0.82, 1.05, 1.35],                        // W1-S5-03: overhead crown radius scale by level 0 to 3
  towerGlass: [0.45, 0.65, 0.85, 1.05],                           // its windows' glow by level
  arlGlass: [0.3, 0.55, 0.8], arlMulti: 1.6, arlLockLit: 0.14,     // [0.1, 0.4, 0.7] before S4-10; the Arlington's windows by locks held (0 to 2), in multiball, and the pulse added while the lock is lit
  arlSize: [1050, 2100, 1150],   // the Arlington's width, height and depth scale: [820, 1640, 900] before S4-10, so its twin towers read from the player's camera
  easeS: 0.5,                  // seconds the tower and windows take to settle
  // W2-P-N03: the painting a multiball shows, by its kind (its own key in `map`); '' = none of its own, so a mode it is stacked on keeps its
  // painting. The Arlington has no painting in the pack (OQ-WF2-01 pruned the promenade); its show is the lit hotel and the gold wash (W2-S2-10).
  multiball: { valley: 'valley', soak: 'soak', arlington: '' },
  // W2-S5-07: every mode painting is night-graded toward the cabinet's midnight violet (a multiply over the picture, in code: the files are
  // untouched), the Derby's daylight track and stands the most. By painting; `all` for the rest.
  night: { all: '#d9d0f0', 'pf-derby': '#c2b7e4' },
};

// W2-P-N03: the square at the middle of a picture `w` x `h` ('cover'), as drawImage's source rectangle, so a painting that is not square is
// cropped to the medallion and never squeezed into it.
export function coverCrop(w, h) { const s = Math.min(w, h); return [(w - s) / 2, (h - s) / 2, s, s]; }
// W2-P-N03: the painting the floor shows for a game: a multiball's own (by its kind), else the mode's, else none
export function modeArtFor(G) {
  const own = G.mb && !G.mb.cooldown ? MODE_ART.multiball[G.mb.kind] || '' : '';
  return own || (G.mode ? G.mode.id : '');
}

// World first (W2-S2-10): each bathhouse's windows follow its own insert (`standby` until it is hit, `lit` once it is, pulsing with it while
// it is the target), and so does a warm glow over its roof, because the play camera sees the roofs and little of the windows. The Arlington
// carries three roof lanterns, one a lock, and a wash of light over its roof that steps up with them and pulses gold in Arlington
// Multiball. Nothing here moves under reduced motion. Reverse any of it here.
export const LANDMARKS = {
  house: { standby: 0.2, lit: 2.2, glow: 0.8, size: [36, 30], h: 24 },      // the windows were 0.9, shimmering, all eight alike; the glow over the roof, its size (mm) and height
  lanterns: [[-21, 781, 47], [0, 777, 56], [21, 781, 47]], r: 4.2,     // each lantern: mm from the hotel's middle, up the table, and above it
  lantern: 1.9,
  wash: { size: [92, 52], at: [778, 60], locks: [0, 0.22, 0.42], lit: 0.1, multi: 0.75, hz: 1.4 },   // its size and place (mm), its strength by locks held, what a lit lock adds, and in multiball
};

// A hit on a pop bumper pulls its skirt down, in its own mm: from 4 above the floor, so it stops short of it (W3-S5-01: the whole toy sank 6 mm, base and all).
// W4-S1-01: the solenoid holds it down `snap` s, then its spring lets it up over `settle` s, critically damped (`w` per s): fast at first,
// easing into its rest and never past it (the skirt has no room above its rest). It followed the glow's fade before, 180 ms from the hit.
export const BUMPER_SKIRT = { drop: 3.5, snap: 0.025, settle: 0.13, w: 40 };
/** How far down a bumper's skirt is, 0 to 1 of BUMPER_SKIRT.drop, `age` s after its hit. */
export function bumperSkirtK(age) {
  const S = BUMPER_SKIRT;
  if (!(age >= 0) || age >= S.snap + S.settle) return 0;
  if (age <= S.snap) return 1;
  const x = age - S.snap, u = x / S.settle;
  return (1 + S.w * x) * Math.exp(-S.w * x) * (1 - u * u);
}
// W4-S1-01: the shooter lane's gate falls shut from where the ball left it and bounces off its stop: it first meets the stop `first` s after
// the ball has gone, each bounce lower (`decay` per s, hardware.js's GATE.closeRate), and lies still after `end` s. It shrank toward shut, without a bounce, before.
export const GATE_BOUNCE = { first: 0.09, decay: GATE.closeRate, end: 0.6 };
/** The gate's angle (rad) `age` s after the last ball let it go from `from` rad. */
export function gateCloseAngle(from, age) {
  const B = GATE_BOUNCE;
  if (!(age >= 0)) return from;
  if (age >= B.end) return 0;
  return from * Math.exp(-B.decay * age) * Math.abs(Math.cos((Math.PI / 2) * (age / B.first)));
}
// W4-S1-02: a ball dropping off the end of the wire (8 mm up) or a ramp lands with a small bounce in the picture, the simulation untouched (it
// puts the ball on the floor at once): it falls the rest of the way in `fall` s, then hops `bounce` mm (less for a lower drop, in proportion to
// `from`) and is down by `dur` s. A ball leaving a ramp under `least` mm up (rolling back out of its mouth) does not hop.
export const BALL_LAND = { fall: 0.04, dur: 0.14, bounce: 2.2, from: 8, least: 1 };
/** Height (mm) the picture adds to a landing ball `age` s after it left the wire or a ramp `h` mm up. */
export function ballLandZ(age, h) {
  const L = BALL_LAND;
  if (!(age >= 0) || age >= L.dur || !(h >= L.least)) return 0;
  if (age < L.fall) { const u = age / L.fall; return h * (1 - u * u); }
  return L.bounce * Math.min(1, h / L.from) * Math.sin(Math.PI * (age - L.fall) / (L.dur - L.fall));
}
// W4-S1-03: eased curves for the overlays that ramped at a constant rate: the bathhouse name flash and the mode paintings' cross-fade
export const easeOutCubic = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : 1 - (1 - u) * (1 - u) * (1 - u));
export const smooth01 = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
/** A bathhouse name flash's opacity `age` s after its hit: cubic ease-out in, held, smoothstep out. */
export function nameFlashAlpha(age) {
  const N = NAME_FLASH;
  return age < 0 ? 0 : age < N.inS ? easeOutCubic(age / N.inS) : age < N.inS + N.holdS ? 1 : 1 - smooth01((age - N.inS - N.holdS) / N.outS);
}
/** How far (mm) it has risen: a cubic ease-out over 0.5 s; none under reduced motion. */
export const nameFlashRise = (age, reduced = false) => (reduced ? 0 : NAME_FLASH.rise * easeOutCubic(age / 0.5));
// W6-S5-07: articulated mechanical toy motion constants (base-pivoted standups, corner-anchored slings, pendulum spinner, plunger anticipation/rebound, saucer drop-in & kickPrep rattle).
export const TARGET_RECOIL = { deg: 9, rad: (9 * Math.PI) / 180, dur: 0.18, snap: 0.025 };
export function targetRecoilRad(age) {
  if (!(age >= 0 && age < TARGET_RECOIL.dur)) return 0;
  if (age <= TARGET_RECOIL.snap) return TARGET_RECOIL.rad * Math.sin((age / TARGET_RECOIL.snap) * (Math.PI / 2));
  const dt = age - TARGET_RECOIL.snap;
  return TARGET_RECOIL.rad * Math.exp(-18 * dt) * Math.cos(44 * dt);
}
export const SLING_FLEX = { bow: 5.0, dur: 0.12, tiltRad: 0.065, tiltDur: 0.16 };
// W4-S1-03 / W4-S4-12 / W4-S1-04: the pendulum, plunger cancel curve, and saucer anim constants live in view2d.js, shared with the flat table
export { SPINNER_PENDULUM, PLUNGER_ANIM, plungerCancelPull, SAUCER_ANIM };

export { probeGL, requiredModels };
function softwareGL(renderer) {
  try {
    const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
    return /swiftshader|llvmpipe|software|basic render/i.test(name);
  } catch { return false; }
}

// ---------------------------------------------------------------------------------------------------------------
// asset packs: classic scripts (file:// safe) that set window.__PB_MODELS / window.__PB_ART (and optional window.__PB_ART3D), loaded by main.js (startLoads).
// W3-S4-04: once the 3D table is built the page lets go of their text (letGoOfPacks): the model pack whole (main.js downloads it again if the table is
// built again after a lost context) and every painting but the two the flat table (view2d.js) and the backglass (main.js) read. The paintings this
// view decoded are kept here, so a rebuild draws them without their text.
const decodedArt = {};
const FLAT_ART = ['pf-full', 'backglass'];
const REQ_NODES = { bumper: ['bumper_skirt'], spinner: ['spinner_plate'], tower: ['tower_mast1', 'tower_mast2', 'tower_mast3', 'tower_deck', 'tower_beacon'] };
export function requiredModeArt() { return [...new Set(Object.values(MODE_ART.map))]; }
export function validateModelPack(T, raw) {
  const required = requiredModels(T), src = raw && typeof raw === 'object' ? raw : {}, missing = required.filter((k) => typeof src[k] !== 'string' || !src[k]);
  return { ok: !missing.length, required, missing };
}
export function validateArtPack(art) {
  const required = requiredModeArt(), src = art && typeof art === 'object' ? art : {}, missing = required.filter((k) => !src[k]);
  return { ok: !missing.length, required, missing };
}
export function hasDecodedModeArt() { return validateArtPack(decodedArt).ok; }
function disposeObj(root) {
  if (!root || !root.traverse) return;
  const geos = new Set(), mats = new Set(), texs = new Set();
  root.traverse((o) => { if (o.geometry) geos.add(o.geometry); for (const m of [].concat(o.material || [])) if (m) mats.add(m); if (o.isInstancedMesh && o.dispose) o.dispose(); });
  for (const m of mats) { for (const v of Object.values(m)) if (v && v.isTexture) texs.add(v); if (m.dispose) m.dispose(); }
  for (const g of geos) if (g.dispose) g.dispose();
  for (const t of texs) if (t.dispose) t.dispose();
}
const fail3d = (packs, msg, parsed = 0, placed = 0) => Object.assign(new Error(msg), { failedPacks: packs, counts: { parsed, placed } });
async function loadPacks() {
  // W3-S4-02: disjoint eager (__PB_ART) + deferred (__PB_ART3D) merge independent of script arrival order; explicit __PB_ART test overrides still take precedence
  const art = {}, src = Object.assign({}, window.__PB_ART3D || {}, window.__PB_ART || {});
  const decode = (keys) => Promise.all([...new Set(keys)].filter((k) => !art[k] && (decodedArt[k] || src[k])).map((k) => new Promise((res) => {
    if (decodedArt[k]) { art[k] = decodedArt[k]; res(); return; }
    const img = new Image(); img.onload = () => { art[k] = img; res(); }; img.onerror = () => res(); img.src = src[k];
  })));
  await decode(['pf-full', ...requiredModeArt()]);   // only the paintings this view draws
  if (!art['pf-full']) await decode(['pf-mountain', 'pf-row']);   // the floor painted in zones, if the one painting cannot be read
  return { art, models: window.__PB_MODELS || null };
}
function letGoOfPacks() {
  window.__PB_MODELS = null;
  if ('__PB_ART3D' in window) window.__PB_ART3D = null;
  const art = window.__PB_ART;
  if (art) for (const k of Object.keys(art)) if (!FLAT_ART.includes(k)) delete art[k];
}
let gltf = null;   // one loader for all of them
function parseGLB(THREE, b64) {
  return new Promise((res) => {
    try {
      const bin = atob(b64), buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      (gltf ||= new THREE.GLTFLoader()).parse(buf.buffer, '', (g) => res(g && g.scene ? g.scene : null), () => res(null));
    } catch { res(null); }
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Give the page's own work (frames, input, the title) a turn between the heavy build steps, say how far along we are, and let the
// caller hold the build (gate) while something more important, a ball in play, is going on.
const yieldUI = () => new Promise((res) => setTimeout(res, 0));
export async function createView3D(canvas, T, lamps, { tier = 'auto', learned = null, cap = null, reducedMotion = () => false, progress = () => {}, gate = null, shouldAbort = null, onArtDecoded = null } = {}) {
  const THREE = window.THREE;
  const ABORT = Symbol('abort');
  const step = async (p) => {
    if (shouldAbort && shouldAbort()) throw ABORT;
    progress(p);
    await yieldUI();
    if (shouldAbort && shouldAbort()) throw ABORT;
    if (gate) await gate();
    if (shouldAbort && shouldAbort()) throw ABORT;
  };
  // W3-P-N02 / W3-S4-02 (CD-WF3-09): verify all required mode art and 14 models before caching decoded images or allocating WebGL resources
  const packs = await loadPacks();
  const artChk = validateArtPack(packs.art);
  if (!artChk.ok) throw fail3d(['art3d.js'], 'missing art: ' + artChk.missing.join(','));
  for (const [k, img] of Object.entries(packs.art)) if (img) decodedArt[k] = img;
  if (onArtDecoded) onArtDecoded();
  const modChk = validateModelPack(T, packs.models);
  if (!modChk.ok) throw fail3d(['models.js'], 'missing models: ' + modChk.missing.join(','));
  const models = {}, freeModels = () => { for (const k of Object.keys(models)) { disposeObj(models[k]); delete models[k]; } };
  let renderer = null, scene = null, envRT = null;
  try {
  await step(0.1);
  let parsedN = 0;
  for (let i = 0; i < modChk.required.length; i++) {
    const k = modChk.required[i], parsed = await parseGLB(THREE, packs.models[k]);
    let hasMesh = false; if (parsed && parsed.traverse) parsed.traverse((n) => { if (n.isMesh) hasMesh = true; });
    const missNode = parsed ? (REQ_NODES[k] || []).find((nm) => !parsed.getObjectByName(nm)) : null;
    if (!parsed || !hasMesh || missNode) { disposeObj(parsed); freeModels(); throw fail3d(['models.js'], 'bad model: ' + k, parsedN); }
    models[k] = parsed; parsedN++;
    await step(0.1 + 0.35 * (i + 1) / modChk.required.length);
  }
  packs.models = null;   // parsed: this view never reads the pack's text again (W3-S4-04)
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!window.__TEST__ });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = LIGHTING_SPEC.exposure;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // auto: software GL → low; touch devices (phones, tablets) → medium, or low with four cores or fewer (S1-27); everything else → high.
  // What the governor settled on last time (the saved `learned` tier) is used instead when it is no higher than the device's own
  // top tier (S6-08). The governor steps down, and back up to the tier it fell from.
  const coarse = () => matchMedia('(pointer: coarse)').matches;
  const weak = () => coarse() && (navigator.hardwareConcurrency || 8) <= 4;
  const topTier = () => coarse() ? 'medium' : 'high';   // the most this device is expected to manage
  // W6-S6-01: the most Automatic may climb to: the device's top, or lower where the governor gave a tier up on an earlier visit (the saved `cap`,
  // cleared when the player picks Automatic again)
  const ceiling = () => { const top = topTier(), c = typeof cap === 'function' ? cap() : ''; return TIER_ORDER.includes(c) && TIER_ORDER.indexOf(c) < TIER_ORDER.indexOf(top) ? c : top; };
  const autoTier = () => {
    if (softwareGL(renderer)) return 'low';
    const top = ceiling(), l = typeof learned === 'function' ? learned() : '';
    if (TIER_ORDER.includes(l) && TIER_ORDER.indexOf(l) <= TIER_ORDER.indexOf(top)) return l;
    return weak() ? 'low' : top;
  };
  const gov = createGovernor();
  let tierName = tier === 'auto' ? autoTier() : tier;
  if (tier === 'auto' && !softwareGL(renderer) && TIER_ORDER.indexOf(tierName) < TIER_ORDER.indexOf(ceiling())) gov.allowUpTo(ceiling());   // a start below the device's own top (a weak phone, or a tier learned on a slow day) may climb back to it, but not to a tier given up on an earlier visit
  let Q = TIERS[tierName] || TIERS.high;
  // one frame for the governor: a step down or up changes the tier (keeping what the governor knows) and tells the page, with the tier it gave up
  let lastWork = -1;
  const govern = (dt, work) => {
    const act = gov.push(dt, tierName, view.canStepUp ? view.canStepUp() : true, work);
    if (act === 'down' || act === 'up') { const gave = gov.givenUp(); view.setTier(TIER_ORDER[TIER_ORDER.indexOf(tierName) + (act === 'up' ? 1 : -1)], true); if (view.onTier) view.onTier(tierName, gave); }
    else if (act === 'toolow' && view.onTooSlow) view.onTooSlow();
    return act;
  };

  scene = new THREE.Scene();
  scene.background = new THREE.Color('#07060c');
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new THREE.RoomEnvironment(); envRT = pmrem.fromScene(room, 0.04);
  room.dispose(); pmrem.dispose();   // baked once: only the picture it made is kept (W3-S5-02)
  scene.environment = envRT.texture;
  scene.environmentIntensity = LIGHTING_SPEC.env;

  // sim (x, y, h) → three (x - W/2, h, H/2 - y)
  const W = T.width, H = T.height, ox = W / 2, oz = H / 2;
  const P = (x, y, h = 0, out = new THREE.Vector3()) => out.set(x - ox, h, oz - y);   // draw() gives it a vector to write to: a frame makes none of its own

  // ------------------------------------------------------------------------------------------- materials
  const woodTex = woodTexture(THREE);   // W3-S3-03: procedural tiling walnut wood-grain + subtle brass-corner-wear map
  const M = {
    wood: new THREE.MeshStandardMaterial({ color: '#ffffff', map: woodTex, roughness: 0.52, metalness: 0 }),
    chrome: new THREE.MeshStandardMaterial({ color: '#e8ecf2', roughness: 0.18, metalness: 1, envMapIntensity: 0.42 }),
    steel: new THREE.MeshPhysicalMaterial({ color: '#3a1d10', roughness: 0.45, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.2 }),   // inner guides: lacquered walnut
    railCap: new THREE.MeshStandardMaterial({ color: '#a8843a', roughness: 0.55, metalness: 0.75, envMapIntensity: 0.5 }),   // brushed brass: no mirror glare
    lacquerTop: new THREE.MeshStandardMaterial({ color: '#b8923e', roughness: 0.4, metalness: 1, envMapIntensity: 0.5 }),   // brushed: rounded caps must not bloom
    rubber: new THREE.MeshStandardMaterial({ color: '#cfc8ba', roughness: 0.7, metalness: 0 }),
    blackRubber: new THREE.MeshStandardMaterial({ color: '#151515', roughness: 0.7, metalness: 0 }),
    target: new THREE.MeshStandardMaterial({ color: '#d9c9a3', roughness: 0.35, metalness: 0.1, emissive: '#ffd877', emissiveIntensity: 0 }),
    rampPlastic: new THREE.MeshPhysicalMaterial({ color: '#bcd6f0', roughness: 0.08, metalness: 0, transparent: true, opacity: 0.2, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }),
    rampEdge: new THREE.MeshPhysicalMaterial({ color: '#dff0ff', roughness: 0.1, metalness: 0, transparent: true, opacity: 0.6, clearcoat: 1 }),
    hole: new THREE.MeshBasicMaterial({ color: '#020205' }),
    apron: new THREE.MeshStandardMaterial({ color: '#2a2740', roughness: 0.4, metalness: 0.6 }),
    ball: new THREE.MeshStandardMaterial({ color: '#f4f6f9', roughness: 0.08, metalness: 1, envMapIntensity: 1.35 }),
    gate: new THREE.MeshStandardMaterial({ color: '#d8dde4', roughness: 0.2, metalness: 1 }),
    wireChrome: new THREE.MeshStandardMaterial({ color: '#97a4b7', roughness: 0.34, metalness: 1, envMapIntensity: 0.35 }),   // the wire ramp: darker and cooler than the gold at the ramp's mouth
    rollWire: new THREE.MeshStandardMaterial({ color: '#c8ccd2', roughness: 0.34, metalness: 1, envMapIntensity: 0.35 }),
    gold: new THREE.MeshStandardMaterial({ color: '#d9a640', roughness: 0.4, metalness: 0.55, envMapIntensity: 0.6 }),   // the posts at the two mouths: brushed gold
    amberLip: new THREE.MeshPhysicalMaterial({ color: '#8f4f14', roughness: 0.25, metalness: 0, transparent: true, opacity: 0.72, clearcoat: 1, emissive: '#ff9a2e', emissiveIntensity: 0.12 }),
    blade: new THREE.MeshStandardMaterial({ color: '#9aa1ab', roughness: 0.38, metalness: 0.9, envMapIntensity: 0.4 }),
    flange: new THREE.MeshStandardMaterial({ color: '#868d97', roughness: 0.55, metalness: 0.35, envMapIntensity: 0.3 }),   // the feet of the guides: brushed, so a bevel neither glares nor goes black
    bladeTop: new THREE.MeshStandardMaterial({ color: '#b9bec5', roughness: 0.45, metalness: 1, envMapIntensity: 0.3 }),
    rampWall: new THREE.MeshPhysicalMaterial({ color: '#cfe4f8', roughness: 0.06, metalness: 0, transparent: true, opacity: 0.2, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }),
    rampLip: new THREE.MeshPhysicalMaterial({ color: '#eef8ff', roughness: 0.1, metalness: 0, transparent: true, opacity: 0.75, clearcoat: 1 }),
    steelFlap: new THREE.MeshStandardMaterial({ color: '#9aa2ad', roughness: 0.35, metalness: 1, envMapIntensity: 0.6 }),
  };

  // W5-S2-02: await Rokkitt Bold before painting canvas textures (decals, playfield, apron, pull scale, labels)
  let fontsReady = true;
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await Promise.race([
        Promise.all([document.fonts.load(`700 16px ${DISPLAY}`), document.fonts.ready]),
        new Promise((r) => setTimeout(r, 1500)),
      ]);
      fontsReady = document.fonts.check(`700 16px ${DISPLAY}`);
    } catch { /* ignore if font API rejects */ }
  }
  const decals = makeDecals(THREE), soft = softTexture(THREE);   // one soft disc for every glow, halo and shadow

  // ------------------------------------------------------------------------------------------- playfield
  // post-wave-6 H3: the Row's own plastic tints with bloom (High, Medium); Low keeps the plastics and the LDR glow it had (see the lamps' gain)
  const pfKey = () => Q.pf + (tierName === 'low' ? ':low' : '');
  let pf = paintPlayfield(T, lamps, packs.art, Q.pf, { rowTints: tierName !== 'low' }), pfFor = pfKey();
  const pfTex = new THREE.CanvasTexture(pf.canvas);
  pfTex.colorSpace = THREE.SRGBColorSpace; pfTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const pfMat = new THREE.MeshPhysicalMaterial({ map: pfTex, roughness: 0.5, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.3, envMapIntensity: 0.55 });
  const pfLow = new THREE.MeshStandardMaterial({ map: pfTex, roughness: 0.55, metalness: 0 });
  // darken the lower playfield under the ball's busiest paths: a gradient on the painting's V coordinate, set by the Ball highlight setting
  const pfDark = { value: HIGHLIGHT.floorDark };
  for (const m of [pfMat, pfLow]) m.onBeforeCompile = (sh) => {
    sh.uniforms.uPfDark = pfDark;
    sh.fragmentShader = 'uniform float uPfDark;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb *= 1.0 - uPfDark * (1.0 - smoothstep(0.03, ' + HIGHLIGHT.floorTo.toFixed(3) + ', vMapUv.y));');
  };
  pfMat.customProgramCacheKey = pfLow.customProgramCacheKey = () => 'pf-dark';
  const pfMesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), pfMat);
  const metals = [];   // {m, metalness, color, low}: each metal of the table as built, and its Low finish (W2-P-N01); filled once the toys are in
  const coats = [];    // {m, clearcoat}: each clearcoated material as built (W3-S2-01); filled once the toys are in
  function applyMaterials() {
    pfMesh.material = tierName === 'low' ? pfLow : pfMat;
    for (const e of metals) { const low = tierName === 'low'; e.m.metalness = low ? LOW_METAL.metalness : e.metalness; e.m.color.copy(low ? e.low : e.color); }
    for (const e of coats) e.m.clearcoat = tierName === 'low' ? 0 : e.clearcoat;   // three builds the program without the coat once it is 0
  }
  applyMaterials();
  pfMesh.rotation.x = -Math.PI / 2; pfMesh.receiveShadow = true;
  scene.add(pfMesh);
  // A texture keeps the storage of the first picture it was given: a picture of another size needs a new one, or it lands in a corner of the old (ruling 20).
  // The old canvas gives its memory back at once rather than when it is collected.
  function setPicture(tex, canvas) { const old = tex.image; if (old.width !== canvas.width || old.height !== canvas.height) tex.dispose(); tex.image = canvas; tex.needsUpdate = true; if (old !== canvas) old.width = old.height = 0; }
  // the painting at this tier's sharpness. It takes a moment, so in play it waits for a table with no ball loose on it (view.quiet); the old one shows until then
  const perf3d = { resizeMs: 0, resizeMaxMs: 0, resizeCount: 0, repaintPfMs: 0, repaintPfMaxMs: 0, repaintPfCount: 0, labelsMs: 0, labelsMaxMs: 0, labelsCount: 0, postMs: 0, postMaxMs: 0, drawMs: 0, drawMaxMs: 0 };
  const passCalls = { main: 0, mainTris: 0, bloom: 0, output: 0, cube: 0, lastCube: 0, total: 0 };
  function repaintPf() {
    const t0 = performance.now();
    pf = paintPlayfield(T, lamps, packs.art, Q.pf, { rowTints: tierName !== 'low' }); pfFor = pfKey(); setPicture(pfTex, pf.canvas);
    const dt = performance.now() - t0; perf3d.repaintPfMs = dt; perf3d.repaintPfCount++; if (dt > perf3d.repaintPfMaxMs) perf3d.repaintPfMaxMs = dt;
  }
  // the lettering is a transparent layer laid over the painting (and over the mode art), repainted when the screen's scale changes (S4-11)
  const lblTex = new THREE.CanvasTexture(document.createElement('canvas'));
  lblTex.colorSpace = THREE.SRGBColorSpace; lblTex.anisotropy = 4;
  const lblMesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: lblTex, transparent: true, depthWrite: false }));
  lblMesh.rotation.x = -Math.PI / 2; lblMesh.position.y = 0.22; lblMesh.renderOrder = 0.5; lblMesh.visible = false;
  scene.add(lblMesh);
  // the mode paintings: one plane each, sharing a canvas texture when two modes use the same painting. Each is drawn in the floor's light: the
  // mood's dimming (artTint, set each frame) and the same darkening toward the foot of the table as the painting under it (W2-S1-02).
  const artPlanes = {}, artTex = {}, artCrop = {}, artTint = { value: 1 }, AS = MODE_ART.size, px = (mm) => mm * 256 / AS;
  const inFloorLight = (m) => {
    const v0 = ((MODE_ART.at[1] - AS / 2) / H).toFixed(5), vk = (AS / H).toFixed(5);
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uPfDark = pfDark; sh.uniforms.uArtTint = artTint;
      sh.fragmentShader = 'uniform float uPfDark;\nuniform float uArtTint;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb *= uArtTint * (1.0 - uPfDark * (1.0 - smoothstep(0.03, ' + HIGHLIGHT.floorTo.toFixed(3) + ', ' + v0 + ' + vMapUv.y * ' + vk + ')));');
    };
    m.customProgramCacheKey = () => 'art-dark';
    return m;
  };
  const restAt = lamps.filter((l) => l.group === 'modes' || l.group === 'bonusx');   // the inserts the painting must not crowd
  for (const [id, key] of Object.entries(MODE_ART.map)) {
    const img = packs.art[key]; if (!img) continue;
    let tex = artTex[key];
    if (!tex) {
      const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), r = px(MODE_ART.ring / 2) - 6;
      const crop = artCrop[key] = coverCrop(img.naturalWidth || img.width, img.naturalHeight || img.height);   // W2-P-N03: cover, never squeezed
      g.drawImage(img, ...crop, 0, 0, 256, 256);
      // W2-S5-07: the night grade, a multiply toward midnight violet
      g.globalCompositeOperation = 'multiply'; g.fillStyle = MODE_ART.night[key] || MODE_ART.night.all; g.fillRect(0, 0, 256, 256);
      // a soft dark rest under the 2X-5X and mode inserts (only where there is painting)
      g.globalCompositeOperation = 'source-atop';
      for (const l of restAt) {
        const x = px(l.x - (MODE_ART.at[0] - AS / 2)), y = px(MODE_ART.at[1] + AS / 2 - l.y), R = px(l.size * MODE_ART.rest[1]);
        const d = g.createRadialGradient(x, y, 0, x, y, R); d.addColorStop(0, `rgba(8,6,14,${MODE_ART.rest[0]})`); d.addColorStop(0.55, `rgba(8,6,14,${MODE_ART.rest[0] * 0.7})`); d.addColorStop(1, 'rgba(8,6,14,0)');
        g.fillStyle = d; g.fillRect(x - R, y - R, 2 * R, 2 * R);
      }
      // inside the medallion only, its edge soft under the ring
      g.globalCompositeOperation = 'destination-in';
      const m = g.createRadialGradient(128, 128, r - 14, 128, 128, r); m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = m; g.fillRect(0, 0, 256, 256);
      tex = artTex[key] = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    }
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(AS, AS), inFloorLight(new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false })));
    plane.rotation.x = -Math.PI / 2; plane.position.copy(P(MODE_ART.at[0], MODE_ART.at[1], 0.2)); plane.renderOrder = -0.5; plane.visible = false;
    scene.add(plane); artPlanes[id] = { plane, a: 0 };
  }
  // the medallion: a dark band between two gold lines, with deco ticks round it, inlaid in the floor round whichever painting shows
  const artRing = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), r = px(MODE_ART.ring / 2), band = px(7);
    g.lineWidth = band; g.strokeStyle = 'rgba(12,9,20,0.86)'; g.beginPath(); g.arc(128, 128, r - band / 2, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = '#d4af37'; g.lineWidth = 2; g.beginPath(); g.arc(128, 128, r, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 1.3; g.beginPath(); g.arc(128, 128, r - band, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(232,194,90,0.85)'; g.lineWidth = 1.2;
    for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2, k = i % 8 === 0 ? 0.15 : 0.3; g.beginPath(); g.moveTo(128 + Math.cos(a) * (r - band * (1 - k)), 128 + Math.sin(a) * (r - band * (1 - k))); g.lineTo(128 + Math.cos(a) * (r - band * k), 128 + Math.sin(a) * (r - band * k)); g.stroke(); }
    g.fillStyle = '#e8c25a';
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + Math.PI / 4, x = 128 + Math.cos(a) * (r - band / 2), y = 128 + Math.sin(a) * (r - band / 2), q = band * 0.55; g.beginPath(); g.moveTo(x + Math.cos(a) * q, y + Math.sin(a) * q); g.lineTo(x - Math.sin(a) * q * 0.6, y + Math.cos(a) * q * 0.6); g.lineTo(x - Math.cos(a) * q, y - Math.sin(a) * q); g.lineTo(x + Math.sin(a) * q * 0.6, y - Math.cos(a) * q * 0.6); g.closePath(); g.fill(); }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(AS, AS), inFloorLight(new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false })));
    mesh.rotation.x = -Math.PI / 2; mesh.position.copy(P(MODE_ART.at[0], MODE_ART.at[1], 0.21)); mesh.renderOrder = -0.4; mesh.visible = false; scene.add(mesh);
    return mesh;
  })();
  const artState = { id: '', t0: 0, level: MODE_ART.steady };   // which painting the mode wants and since when (game time), and how strong the paintings are now
  // the plunger's scale lies on the lane's floor; it is drawn where the tip, 14 mm up, is seen against the floor from this camera (placePullScale)
  const pullTex = new THREE.CanvasTexture(paintPullScale(T, 6)); pullTex.colorSpace = THREE.SRGBColorSpace; pullTex.anisotropy = 4;
  const pullMesh = new THREE.Mesh(new THREE.PlaneGeometry(PULL_SCALE.x1 - PULL_SCALE.x0, T.plunger.maxPull), new THREE.MeshBasicMaterial({ map: pullTex, transparent: true, opacity: 0.85, depthWrite: false }));
  pullMesh.rotation.x = -Math.PI / 2; pullMesh.renderOrder = 0.5; scene.add(pullMesh);
  const labelList = allLabels(lamps);
  let lblKey = '', lblScales = [];
  // cabinet body around the playfield
  const cab = new THREE.Mesh(new THREE.BoxGeometry(W + 60, 40, H + 40), M.wood);
  cab.position.set(0, -20.5, 0); scene.add(cab);

  await step(0.6);
  // ------------------------------------------------------------------------------------------- walls
  const geo = { rollWire: [], amber: [], gold: [], blackRubber: [], flange: [], blade: [], bladeTop: [], rampRibbon: [], rampLip: [], wire: [], railCap: [], wood: [], chrome: [], rubber: [], black: [], target: [], gate: [], ramp: [], rampEdge: [], steel: [], brass: [] };
  const box = (a, b, w, h, y0, bucket, extra = 0) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) + extra;
    const g = new THREE.BoxGeometry(L, h, w);
    g.rotateY(Math.atan2(dy, dx));
    const m = P((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, y0 + h / 2);
    g.translate(m.x, m.y, m.z);
    geo[bucket].push(g);
  };
  const cyl = (x, y, r, h, y0, bucket, seg = 20) => { const g = new THREE.CylinderGeometry(r, r, h, seg); const m = P(x, y, y0 + h / 2); g.translate(m.x, m.y, m.z); geo[bucket].push(g); };
  const rod = ({ a, b, r }, bucket, seg = 8) => { const p = P(...a), d = P(...b).sub(p), g = new THREE.CylinderGeometry(r, r, d.length(), seg); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())); g.translate(p.x + d.x / 2, p.y + d.y / 2, p.z + d.z / 2); geo[bucket].push(g); };
  const targets = [], slingBands = [];
  const roundCap = (a, b, r, y0, bucket) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) + r * 2;
    const g = new THREE.CylinderGeometry(r, r, L, 10, 1); g.rotateZ(Math.PI / 2); g.rotateY(Math.atan2(dy, dx));
    const m = P((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, y0); g.translate(m.x, m.y, m.z); geo[bucket].push(g);
  };
  T.segs.forEach((s, i) => {
    if (s.vis === 'none') return;
    const a = [s.ax, s.ay], b = [s.bx, s.by];
    if (s.mask === LAYER.FIELD) {
      if (s.kind === K.WALL) {
        const outer = s.group === 'rail';
        if (outer) { box(a, b, s.r * 2, 34, 0, 'wood', s.r * 2); roundCap(a, b, s.r * 0.8, 34, 'railCap'); }
        else { box(a, b, 2.2, 12, 0, 'blade', 0); roundCap(a, b, 1.5, 12, 'bladeTop'); }   // a thin stainless guide with a rolled top
      } else if (s.kind === K.RUBBER || s.kind === K.SLING) {
        if (s.kind === K.SLING) {
          // W6-S5-07: segmented corner-anchored rubber band — endpoints stay pinned to the posts (weight 0) while the midpoint bows along kick normal
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const g = new THREE.CapsuleGeometry(s.r, L, 4, 10, 12);
          const posAttr = g.attributes.position, weights = new Float32Array(posAttr.count);
          for (let vi = 0; vi < posAttr.count; vi++) {
            const u = Math.max(0, Math.min(1, posAttr.getY(vi) / L + 0.5));
            weights[vi] = (u < 1e-4 || u > 1 - 1e-4) ? 0 : Math.sin(Math.PI * u);
          }
          g.rotateZ(Math.PI / 2);
          g.rotateY(Math.atan2(b[1] - a[1], b[0] - a[0]));
          const basePos = new Float32Array(posAttr.array);
          const band = new THREE.Mesh(g, M.blackRubber);
          band.position.copy(P((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 7)); band.castShadow = true; scene.add(band);
          slingBands.push({ mesh: band, posAttr, basePos, weights, n: [s.nx, s.ny], side: s.sw >= 0 ? T.swName[s.sw].slice(-1) : 'L', lastFlex: 0, endDrift: 0 });
        } else {
          box(a, b, s.r * 2, 11, 2, 'rubber', s.r * 2);
          box(a, b, s.r * 2 - 2, 9, 13, 'steel', 0);
        }
      } else if (s.kind === K.TARGET) {
        // W6-S5-07: base-pivoted at floor z = 0 (geometry shifted +4 up) so hits recoil 9 deg backward like a leaf spring
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const g = new THREE.BoxGeometry(L * 0.86, 8, 3); g.translate(0, 4, 0);
        const mesh = new THREE.Mesh(g, M.target.clone());
        const m = P((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0); mesh.position.copy(m);
        mesh.rotation.order = 'YXZ'; mesh.rotation.y = Math.atan2(b[1] - a[1], b[0] - a[0]);
        mesh.castShadow = true; scene.add(mesh); targets.push({ seg: i, mesh, name: s.name });
      }   // the one-way gate (K.GATE) is built below, from its own parts
    } else if (s.mask === (LAYER.FIELD | LAYER.RAMP)) {
      box(a, b, 2.2, 20, 0, 'blade', 0); roundCap(a, b, 1.5, 20, 'bladeTop');
    }
  });
  // each inner guide's blade stands on a bevelled flange, near the width a ball stops at
  for (const { a, b, side } of flanges(T)) {
    const sh = new THREE.Shape(); [...side, ...[...side].reverse().map(([x, z]) => [-x, z])].forEach(([x, z], i) => (i ? sh.lineTo(x, z) : sh.moveTo(x, z))); sh.closePath();
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), g = new THREE.ExtrudeGeometry(sh, { depth: L, bevelEnabled: false });
    g.rotateY(Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2); const m = P(...a); g.translate(m.x, m.y, m.z); geo.flange.push(g);
  }
  // ramp: floor strip and side walls from the ramp centre line; wire rails as tubes
  const rampZ = pathZ;
  const ramp = T.ramps.find((r) => r.layer === LAYER.RAMP), wire = T.ramps.find((r) => r.layer === LAYER.WIRE);
  if (ramp) {
    // its mouth: the steel flap, and the amber lip across the ramp just past it, both as wide as the table's own mouth
    const mo = rampMouth(T), ang = Math.atan2(mo.dir[1], mo.dir[0]);
    { const [x0, y0] = mo.at;
      const flap = new THREE.Mesh(new THREE.BoxGeometry(mo.width - 2, 1.2, 22), M.steelFlap); flap.position.copy(P(x0 - Math.cos(ang) * 6, y0 - Math.sin(ang) * 6, 0.8)); flap.rotation.y = ang + Math.PI / 2; flap.receiveShadow = true; scene.add(flap);
      const s = (LIP.from + LIP.to) / 2, lip = new THREE.BoxGeometry(mo.lipWidth, LIP.t, LIP.to - LIP.from); lip.rotateX(-mo.slope); lip.rotateY(ang + Math.PI / 2);
      const m = P(x0 + Math.cos(ang) * s, y0 + Math.sin(ang) * s, s * Math.tan(mo.slope) + LIP.lift); lip.translate(m.x, m.y, m.z); geo.amber.push(lip); }
    // floor: offset the centre line by ±half width, linearly tapered from 26 mm to 19 mm across the first 70 mm (W2-S3-05)
    const pos = [];
    for (const seg of rampFloorStrip(T)) {
      const q = [P(seg.L0[0], seg.L0[1], seg.z0 + 1), P(seg.R0[0], seg.R0[1], seg.z0 + 1), P(seg.L1[0], seg.L1[1], seg.z1 + 1), P(seg.R1[0], seg.R1[1], seg.z1 + 1)];
      pos.push(...q[0].toArray(), ...q[1].toArray(), ...q[2].toArray(), ...q[1].toArray(), ...q[3].toArray(), ...q[2].toArray());
    }
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); fg.computeVertexNormals();
    geo.ramp.push(fg);
    for (const q of rampPosts(T)) rod(q, 'brass');   // what holds it up
  }
  if (ramp) for (const wl of T.spec.walls.filter((q) => (q.mask || 1) & LAYER.RAMP)) {
    // one continuous wall per rail: a vertical ribbon 16 mm tall following the ramp's height, plus a rounded lip
    const pts = [];
    for (let i = 0; i < wl.pts.length - 1; i++) {
      const [x0, y0] = wl.pts[i], [x1, y1] = wl.pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 6));
      for (let k = 0; k < n; k++) { const t = k / n; pts.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]); }
    }
    pts.push(wl.pts[wl.pts.length - 1]);
    const pos = [], lip = [], mouth = /^ramp(BlockL|MouthR)$/.test(wl.name) ? Math.ceil(Math.hypot(wl.pts[1][0] - wl.pts[0][0], wl.pts[1][1] - wl.pts[0][1]) / 6) : 0;   // how much of its edge is the mouth's, in amber
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], z0 = rampZ(ramp, x0, y0), z1 = rampZ(ramp, x1, y1);
      const a0 = P(x0, y0, z0), a1 = P(x1, y1, z1), b0 = P(x0, y0, z0 + 16), b1 = P(x1, y1, z1 + 16);
      pos.push(...a0.toArray(), ...a1.toArray(), ...b0.toArray(), ...b0.toArray(), ...a1.toArray(), ...b1.toArray());
    }
    for (const [x, y] of pts) lip.push(P(x, y, rampZ(ramp, x, y) + 16));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    geo.rampRibbon.push(g);
    const edge = (at, bucket, r) => { if (at.length > 1) geo[bucket].push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(at, false, 'centripetal'), at.length * 2, r, 6, false)); };
    if (mouth) edge(lip.slice(0, mouth + 1), 'amber', 2);
    edge(lip.slice(mouth), 'rampLip', 1.4);
  }
  if (wire) {
    for (const s of T.segs.filter((q) => q.mask === LAYER.WIRE)) {
      const za = rampZ(wire, s.ax, s.ay), zb = rampZ(wire, s.bx, s.by);
      for (const dz of [3, 15]) {
        const curve = new THREE.LineCurve3(P(s.ax, s.ay, za + dz), P(s.bx, s.by, zb + dz));
        geo.wire.push(new THREE.TubeGeometry(curve, 2, 1.6, 8, false));
      }
    }
    // it hangs from brackets on the walls: nothing stands in a lane below it
    for (const q of wireBrackets(T)) rod(q, 'wire');
    for (const q of wireTies(T)) rod(q, 'wire', 6);   // and the ties between its two rails
  }
  // posts and bumpers
  const bumpers = [], entries = entryPosts(T);
  for (const c of T.circles) {
    if (c.kind === K.BUMPER) { bumpers.push(c); continue; }
    if (!(c.mask & LAYER.FIELD)) continue;
    const entry = entries.find((e) => e.name === c.name);
    if (!entry) cyl(c.x, c.y, c.r * 0.42, 15, 0, 'chrome', 14);
    if (!entry) { const bolt = new THREE.SphereGeometry(c.r * 0.5, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2); const m = P(c.x, c.y, 15); bolt.translate(m.x, m.y, m.z); geo.chrome.push(bolt); }
    const ring = new THREE.TorusGeometry(c.r * 0.86, c.r * 0.4, 10, 24); ring.rotateX(Math.PI / 2);
    const m = P(c.x, c.y, 7); ring.translate(m.x, m.y, m.z); geo.rubber.push(ring);
  }
  // the posts at the two mouths: gold, with a gold ball or (below) a lamp on top
  for (const e of entries) {
    for (const q of e.rods) rod(q, 'gold', 18);
    if (e.lamp) continue;
    const ball = new THREE.SphereGeometry(ENTRY.ball, 14, 10), m = P(...e.ball); ball.translate(m.x, m.y, m.z); geo.gold.push(ball);
  }
  // holes: the Vapors is a scoop, a dark mouth under an arch of brushed steel with a warm light in it; the Arlington's is a saucer, a chrome cup
  const holeGlows = {}, holeGlowList = [];
  for (const h of T.holes) {
    const scoop = h.vis === 'scoop', named = (o, name) => { o.name = name; scene.add(o); return o; };
    const disc = named(new THREE.Mesh(new THREE.CircleGeometry(h.r + 1, 32), scoop ? M.hole : new THREE.MeshBasicMaterial({ map: cupTexture(THREE) })), 'hole-' + h.vis); disc.rotation.x = -Math.PI / 2; disc.position.copy(P(h.x, h.y, 0.3));
    const rim = new THREE.TorusGeometry(h.r + 2, 1.6, 8, 28); rim.rotateX(Math.PI / 2); const m = P(h.x, h.y, 0.8); rim.translate(m.x, m.y, m.z); geo.chrome.push(rim);
    if (!scoop) {
      const sglow = named(new THREE.Mesh(new THREE.PlaneGeometry(h.r * 2.6, h.r * 2.6), new THREE.MeshBasicMaterial({ map: soft, color: '#ffbe5c', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })), 'saucer-glow');
      sglow.rotation.x = -Math.PI / 2; sglow.position.copy(P(h.x, h.y, 0.55)); sglow.renderOrder = 1; sglow.visible = false;
      const entry = { name: h.name, mesh: sglow, base: 0 }; holeGlows[h.name] = entry; holeGlowList.push(entry);
      continue;
    }
    const glow = named(new THREE.Mesh(new THREE.PlaneGeometry(h.r * 2.6, h.r * 2.6), new THREE.MeshBasicMaterial({ map: soft, color: '#ff7a5c', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })), 'scoop-glow');
    glow.rotation.x = -Math.PI / 2; glow.position.copy(P(h.x, h.y, 0.5)); glow.renderOrder = 1;
    const entry = { name: h.name, mesh: glow, base: 0.85 }; holeGlows[h.name] = entry; holeGlowList.push(entry);
    const fx = 2 * CX - 177.5 - h.x, fy = 110 - h.y, L = Math.hypot(fx, fy), ux = fx / L, uy = fy / L, a = HOOD.half, b = a + HOOD.wall;
    const arch = new THREE.Shape(); arch.moveTo(b, 0); arch.lineTo(b, HOOD.leg); arch.absarc(0, HOOD.leg, b, 0, Math.PI, false); arch.lineTo(-b, 0); arch.lineTo(-a, 0); arch.lineTo(-a, HOOD.leg); arch.absarc(0, HOOD.leg, a, Math.PI, 0, true); arch.lineTo(a, 0); arch.closePath();
    const hood = named(new THREE.Mesh(new THREE.ExtrudeGeometry(arch, { depth: HOOD.depth, bevelEnabled: false, curveSegments: 14 }), new THREE.MeshStandardMaterial({ color: '#b4bac2', roughness: 0.42, metalness: 0.55, envMapIntensity: 0.7 })), 'scoop-hood');
    hood.position.copy(P(h.x + ux * HOOD.s, h.y + uy * HOOD.s, 0)); hood.rotation.y = Math.atan2(ux, -uy); hood.castShadow = hood.receiveShadow = true;
  }
  // the wires in the rollover slots, and the gate at the top of the shooter lane: its mount, and the flap that swings from it
  for (const q of rolloverWires(T)) rod(q, 'rollWire');
  for (const q of gateMount()) rod(q, 'gate');
  const flap = new THREE.Group();
  { const { a, b, bar, foot, from, to } = GATE, L = Math.hypot(b[0] - a[0], b[1] - a[1]), h = bar - foot, x0 = (from - 0.5) * L, x1 = (to - 0.5) * L;
    const bit = (p, q) => { const A = new THREE.Vector3(...p), D = new THREE.Vector3(...q).sub(A), m = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, D.length(), 8), M.gate); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), D.clone().normalize()); m.position.copy(A.addScaledVector(D, 0.5)); m.castShadow = true; flap.add(m); };
    bit([x0, 0, 0], [x0, -h, 0]); bit([x1, 0, 0], [x1, -h, 0]); bit([x0, -h, 0], [x1, -h, 0]);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 12, 0.8), M.steelFlap); plate.position.set(0, 7 - h, 0); plate.castShadow = true; flap.add(plate);
    flap.position.copy(P((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, bar)); flap.rotation.order = 'YXZ'; flap.rotation.y = Math.atan2(b[1] - a[1], b[0] - a[0]); scene.add(flap); }
  // slingshot plastics (W6-S5-07: centroid-pivoted so kicks tilt along the kick normal on an eased overshoot curve)
  const slings = {};
  for (const side of ['L', 'R']) {
    const sl = T.segs.find((q) => q.name === 'slingBody' + side);
    const pts = T.spec.walls.find((wl) => wl.name === 'slingBody' + side).pts;
    const shp = new THREE.Shape(); pts.forEach((p, i) => { const v = P(p[0], p[1]); i ? shp.lineTo(v.x, -v.z) : shp.moveTo(v.x, -v.z); }); shp.closePath();
    const g = new THREE.ExtrudeGeometry(shp, { depth: 3.5, bevelEnabled: true, bevelSize: 0.8, bevelThickness: 0.8, bevelSegments: 2 }); g.rotateX(-Math.PI / 2); g.translate(0, 24, 0);
    // planar UVs over the plastic's footprint so the printed art lands on it
    { const pa = g.attributes.position, uv = new Float32Array(pa.count * 2); const xs = pts.map((p) => P(p[0], p[1])); const minX = Math.min(...xs.map((v) => v.x)), maxX = Math.max(...xs.map((v) => v.x)), minZ = Math.min(...xs.map((v) => v.z)), maxZ = Math.max(...xs.map((v) => v.z));
      for (let k = 0; k < pa.count; k++) { uv[k * 2] = (pa.getX(k) - minX) / (maxX - minX); uv[k * 2 + 1] = 1 - (pa.getZ(k) - minZ) / (maxZ - minZ); } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }
    const cx = pts.reduce((acc, q) => acc + q[0], 0) / pts.length, cy = pts.reduce((acc, q) => acc + q[1], 0) / pts.length;
    const c3 = P(cx, cy, 24);
    g.translate(-c3.x, -24, -c3.z);
    const plastic = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ map: decals.sling[side], roughness: 0.18, transparent: true, opacity: 0.9, clearcoat: 1, emissive: side === 'L' ? '#ff5a3c' : '#2fbfae', emissiveIntensity: SLING_GLOW.rest }));
    plastic.position.copy(c3);
    const sb = slingBands.find((q) => q.side === side);
    plastic.userData.tiltAxis = sb ? new THREE.Vector3(-sb.n[1], 0, -sb.n[0]).normalize() : new THREE.Vector3(0, 0, 1);
    plastic.userData.tilt = 0;
    // a chrome post with a black rubber ring at each corner
    for (const p of pts) { cyl(p[0], p[1], 2.4, 23, 0, 'chrome', 12); const ring = new THREE.TorusGeometry(5.2, 2.2, 8, 20); ring.rotateX(Math.PI / 2); const m = P(p[0], p[1], 8); ring.translate(m.x, m.y, m.z); geo.blackRubber.push(ring); }
    plastic.castShadow = true; scene.add(plastic);
    slings[side] = plastic;
  }
  // shooter lane floor and apron
  // apron: enamelled steel with gilded scallop-and-sculpin Deco border (town-content.md §13), drain-trough scuffs, two instruction cards and a dark drain notch between the flippers
  const apronCards = [];
  let apronScrollwork = false;
  let apronMotif = false;
  const apronTex = (() => {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 144;
    const g = c.getContext('2d'), k = 1024 / 462;
    const gr = g.createLinearGradient(0, 0, 0, 144); gr.addColorStop(0, '#2c2846'); gr.addColorStop(1, '#14121f');
    g.fillStyle = gr; g.fillRect(0, 0, 1024, 144);
    g.strokeStyle = '#d4af37'; g.lineWidth = 4.5; g.strokeRect(6, 6, 1012, 132);
    g.lineWidth = 1.8; g.strokeRect(16, 16, 992, 112);
    // drain notch (x 196..290 in table mm, relative to the apron's left edge at x 13.5)
    const nx0 = (196 - 13.5) * k, nx1 = (290 - 13.5) * k, ncx = (nx0 + nx1) / 2;
    g.fillStyle = '#050409'; g.beginPath(); g.moveTo(nx0, 0); g.lineTo(nx1, 0); g.lineTo(nx1 - 30, 90); g.lineTo(nx0 + 30, 90); g.closePath(); g.fill();
    // W3-S3-03: subtle drain-trough metallic scuffing from chrome pinball exits (inside throat & flanking bevel cheeks, clear of cards)
    g.save();
    g.lineCap = 'round';
    // faint brushed metallic sheen curving down into the dark trough throat
    const troughSheen = g.createRadialGradient(ncx, 22, 8, ncx, 48, 86);
    troughSheen.addColorStop(0, 'rgba(186,202,226,0.16)');
    troughSheen.addColorStop(0.55, 'rgba(162,178,205,0.08)');
    troughSheen.addColorStop(1, 'rgba(162,178,205,0)');
    g.beginPath(); g.moveTo(nx0 + 2, 0); g.lineTo(nx1 - 2, 0); g.lineTo(nx1 - 31, 88); g.lineTo(nx0 + 31, 88); g.closePath();
    g.save(); g.clip();
    g.fillStyle = troughSheen; g.fillRect(nx0, 0, nx1 - nx0, 90);
    for (let i = 0; i < 12; i++) {
      const u = (i + 0.5) / 12 - 0.5, sx = ncx + u * 136, ex = ncx + u * 82;
      g.strokeStyle = `rgba(204,218,238,${(0.14 + (i % 3) * 0.045).toFixed(3)})`;
      g.lineWidth = i % 2 ? 1.1 : 1.5;
      g.beginPath(); g.moveTo(sx, 8 + (i % 4) * 5); g.quadraticCurveTo((sx + ex) * 0.5 + (i % 2 ? 4 : -4), 44, ex, 76 + (i % 3) * 4); g.stroke();
    }
    g.restore();
    // fine enamel scuff arcs along the left and right apron cheeks beside the drain notch
    for (const s of [-1, 1]) {
      const edgeX = s < 0 ? nx0 : nx1;
      for (let i = 0; i < 6; i++) {
        g.strokeStyle = `rgba(216,226,242,${(0.08 + (i % 3) * 0.035).toFixed(3)})`;
        g.lineWidth = 1.0;
        const ox = edgeX + s * (7 + i * 5.2), oy = 18 + i * 11;
        g.beginPath(); g.moveTo(ox, oy); g.quadraticCurveTo(ox - s * 5, oy + 12, ox - s * (9 + (i % 2) * 3), oy + 24); g.stroke();
      }
    }
    g.restore();
    g.strokeStyle = '#d4af37'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(nx0, 0); g.lineTo(nx1, 0); g.lineTo(nx1 - 30, 90); g.lineTo(nx0 + 30, 90); g.closePath(); g.stroke();
    // W2-S3-05: gilded inner lip edging on the split wing faces (x=196, x=290) and front sill edge (y=23) framing the recessed trough
    g.lineWidth = 2.6;
    g.beginPath(); g.moveTo(nx0 - 1.5, 6); g.lineTo(nx0 - 1.5, 91.5); g.lineTo(nx1 + 1.5, 91.5); g.lineTo(nx1 + 1.5, 6); g.stroke();
    // W3-S3-03: gilded scallop-and-sculpin Deco arch border (research/town-content.md §13, visual-style-guide.md Motif #3)
    // Drawn strictly in the top/bottom border bands (y 17..26 and y 118..127) and central trough arch (y 93..126), clear of cards (y 30..114)
    const scallop = (cx, cy, r, dir) => {
      g.save();
      g.strokeStyle = '#e2be58'; g.fillStyle = 'rgba(212,175,55,0.22)'; g.lineWidth = 1.1;
      g.beginPath();
      const a0 = dir > 0 ? 0.14 * Math.PI : 1.14 * Math.PI, a1 = dir > 0 ? 0.86 * Math.PI : 1.86 * Math.PI;
      g.moveTo(cx, cy); g.arc(cx, cy, r, a0, a1, false); g.closePath(); g.fill(); g.stroke();
      for (let rib = 0; rib < 7; rib++) {
        const a = a0 + (rib / 6) * (a1 - a0);
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.stroke();
      }
      g.fillStyle = '#ffd877'; g.beginPath(); g.arc(cx, cy, 1.3, 0, Math.PI * 2); g.fill();
      g.restore();
    };
    const sculpin = (cx, cy, s, flip = 1) => {
      g.save();
      g.translate(cx, cy); g.scale(flip, 1);
      g.fillStyle = '#d4af37'; g.strokeStyle = '#ffd877'; g.lineWidth = 0.8;
      // broad head + tapering body
      g.beginPath(); g.ellipse(-s * 0.15, 0, s * 0.62, s * 0.34, 0, 0, Math.PI * 2); g.fill(); g.stroke();
      // triangular tail fin
      g.beginPath(); g.moveTo(s * 0.38, 0); g.lineTo(s * 0.92, -s * 0.34); g.lineTo(s * 0.92, s * 0.34); g.closePath(); g.fill();
      // fanned pectoral fin
      g.strokeStyle = '#ffd877'; g.lineWidth = 0.9;
      for (let f = -1; f <= 1; f++) { g.beginPath(); g.moveTo(-s * 0.12, 0); g.lineTo(s * 0.16, s * (0.46 + f * 0.1)); g.stroke(); }
      g.fillStyle = '#1b1628'; g.beginPath(); g.arc(-s * 0.44, -s * 0.08, 0.85, 0, Math.PI * 2); g.fill();
      g.restore();
    };
    // top border frieze (left & right wings, clear of drain notch and cards)
    for (let x = 44; x <= 368; x += 54) { scallop(x, 17, 7.6, 1); if (x + 27 <= 376) sculpin(x + 27, 22, 6.2, 1); }
    for (let x = 656; x <= 980; x += 54) { scallop(x, 17, 7.6, 1); if (x + 27 <= 986) sculpin(x + 27, 22, 6.2, -1); }
    // bottom border frieze across full apron width
    for (let x = 44; x <= 980; x += 54) {
      if (Math.abs(x - ncx) < 42) continue;
      scallop(x, 127, 7.6, -1);
      if (x + 27 <= 986 && Math.abs(x + 27 - ncx) >= 42) sculpin(x + 27, 122, 6.2, x < ncx ? 1 : -1);
    }
    // central gilded Deco arch crowning the apron below the drain notch
    g.save();
    g.strokeStyle = '#d4af37'; g.lineWidth = 1.8;
    g.beginPath(); g.arc(ncx, 127, 34, Math.PI * 1.06, Math.PI * 1.94, false); g.stroke();
    g.strokeStyle = 'rgba(255,216,119,0.72)'; g.lineWidth = 1.2;
    g.beginPath(); g.arc(ncx, 127, 28, Math.PI * 1.08, Math.PI * 1.92, false); g.stroke();
    scallop(ncx, 127, 14.5, -1);
    sculpin(ncx - 22, 117, 6.4, 1); sculpin(ncx + 22, 117, 6.4, -1);
    // stepped Deco corner brackets on inner border
    g.strokeStyle = 'rgba(255,216,119,0.75)'; g.lineWidth = 1.5;
    for (const [cx0, sx] of [[16, 1], [1008, -1]]) for (const [cy0, sy] of [[16, 1], [128, -1]]) {
      g.beginPath(); g.moveTo(cx0, cy0 + sy * 12); g.lineTo(cx0 + sx * 12, cy0 + sy * 12); g.lineTo(cx0 + sx * 12, cy0); g.stroke();
    }
    g.restore();
    apronMotif = true;
    // instruction cards (W6-S2-03): on touch screens the right apron sits under #b-launch, so keep THE VAPORS / STARTS MODES
    // on the unobstructed left apron and decorate the right wing with subtle gilded Art Deco scrollwork (W2-S2-04);
    // on desktop upgrade the redundant left card to live rules (OQ-WF7-W2-01 + W1-S4-01)
    const card = (side, x, w, lines) => {
      g.fillStyle = '#efe4c8'; g.fillRect(x, 30, w, 84); g.strokeStyle = '#7a5a20'; g.lineWidth = 2; g.strokeRect(x + 4, 34, w - 8, 76);
      g.fillStyle = '#2a1a10'; g.textAlign = 'center';
      lines.forEach(([t, f], i) => { g.font = f; g.fillText(t, x + w / 2, 66 + i * 30, w - 20); });
      apronCards.push({ side, lines: lines.map(([t]) => t) });
    };
    const decoScrollwork = (x, y, w, h) => {
      const cx = x + w / 2, cy = y + h / 2, cut = 11;
      g.save();
      g.lineCap = 'round'; g.lineJoin = 'round';
      // notched Art Deco hairline frame (keeps (cx, y+10) dark enamelled violet for W6-S2-03 rightCream check)
      g.strokeStyle = 'rgba(212,175,55,0.44)'; g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(x + cut, y + 2); g.lineTo(x + w - cut, y + 2); g.lineTo(x + w - 2, y + cut);
      g.lineTo(x + w - 2, y + h - cut); g.lineTo(x + w - cut, y + h - 2); g.lineTo(x + cut, y + h - 2);
      g.lineTo(x + 2, y + h - cut); g.lineTo(x + 2, y + cut); g.closePath(); g.stroke();
      // stepped corner ornaments
      g.strokeStyle = 'rgba(255,216,119,0.48)'; g.lineWidth = 1.4;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const px = cx + sx * (w / 2 - 12), py = cy + sy * (h / 2 - 12);
        g.beginPath(); g.moveTo(px - sx * 16, py); g.lineTo(px, py); g.lineTo(px, py - sy * 10); g.stroke();
      }
      // central Deco sunburst fan & diamond jewel
      const fy = cy + 16;
      g.strokeStyle = 'rgba(212,175,55,0.52)'; g.lineWidth = 1.6;
      for (let i = -3; i <= 3; i++) {
        const a = -Math.PI / 2 + i * 0.34, r1 = i === 0 ? 32 : Math.abs(i) === 1 ? 30 : Math.abs(i) === 2 ? 27 : 23;
        g.beginPath(); g.moveTo(cx + Math.cos(a) * 11, fy + Math.sin(a) * 11); g.lineTo(cx + Math.cos(a) * r1, fy + Math.sin(a) * r1); g.stroke();
      }
      for (const r of [18, 31]) { g.beginPath(); g.arc(cx, fy, r, -Math.PI * 0.88, -Math.PI * 0.12); g.stroke(); }
      g.fillStyle = 'rgba(212,175,55,0.68)';
      g.beginPath(); g.moveTo(cx, fy - 7); g.lineTo(cx + 9, fy); g.lineTo(cx, fy + 7); g.lineTo(cx - 9, fy); g.closePath(); g.fill();
      // symmetrical gilded S-scroll volutes & filigree diamond accents
      g.strokeStyle = 'rgba(212,175,55,0.58)'; g.lineWidth = 2;
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(cx + s * 38, cy + 14);
        g.bezierCurveTo(cx + s * 56, cy - 18, cx + s * 84, cy - 18, cx + s * 104, cy + 4);
        g.bezierCurveTo(cx + s * 116, cy + 16, cx + s * 130, cy + 6, cx + s * 124, cy - 6);
        g.stroke();
        g.beginPath();
        g.moveTo(cx + s * 42, cy + 20);
        g.bezierCurveTo(cx + s * 68, cy + 24, cx + s * 96, cy + 22, cx + s * 132, cy + 12);
        g.stroke();
        g.beginPath();
        g.moveTo(cx + s * 50, cy - 16);
        g.bezierCurveTo(cx + s * 74, cy - 26, cx + s * 106, cy - 24, cx + s * 132, cy - 12);
        g.stroke();
        g.fillStyle = 'rgba(255,216,119,0.62)';
        const dx = cx + s * 76;
        g.beginPath(); g.moveTo(dx, cy - 5); g.lineTo(dx + 6, cy); g.lineTo(dx, cy + 5); g.lineTo(dx - 6, cy); g.closePath(); g.fill();
      }
      g.restore();
    };
    const apronHead = `700 24px ${DISPLAY}`, apronSub = `700 19px ${SANS_FONT}`;
    decals.font.used.apron = apronHead; decals.font.used.apronSub = apronSub;
    const vaporsCard = [['THE VAPORS', `700 26px ${DISPLAY}`], ['STARTS MODES', apronSub]];
    if (matchMedia('(pointer: coarse)').matches) {
      card('L', 40, 300, vaporsCard);
      decoScrollwork(684, 30, 300, 84);
      apronScrollwork = true;
    } else {
      card('L', 40, 300, [['RAMP LIGHTS LOCK', apronHead], ['143°F = 2X BOIL', apronSub]]);
      card('R', 684, 300, vaporsCard);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  })();
  M.apron.map = apronTex; M.apron.color.set('#ffffff'); M.apron.metalness = 0.35; M.apron.roughness = 0.42;
  const merge = THREE.mergeGeometries;
  // W2-S3-05: split enamelled apron wings + front Deco sill framing a recessed dark drain trough (x=196..290), merged into one M.apron draw call (W3-S4-03)
  const apronPartsGeo = (() => {
    const A = APRON, G = A.trough, AW = A.x1 - A.x0, AD = A.y1 - A.y0;
    const uT0 = ((G.x0 - A.x0) * (1024 / AW) + 32) / 1024, uT1 = ((G.x1 - A.x0) * (1024 / AW) - 32) / 1024;
    const vT0 = 1 - 88 / 144, vT1 = 1 - 2 / 144;
    return apronParts().map((part) => {
      const g = new THREE.BoxGeometry(part.x1 - part.x0, part.z1 - part.z0, part.y1 - part.y0);
      const m = P((part.x0 + part.x1) / 2, (part.y0 + part.y1) / 2, (part.z0 + part.z1) / 2);
      g.translate(m.x, m.y, m.z);
      const pos = g.attributes.position, nrm = g.attributes.normal, uv = g.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const tx = pos.getX(i) + ox, ty = oz - pos.getZ(i);
        if (nrm.getY(i) > 0.5) {
          if (part.kind === 'trough') {
            const ux = (tx - G.x0) / (G.x1 - G.x0), uy = (ty - G.y0) / (G.y1 - G.y0);
            uv.setXY(i, uT0 + (uT1 - uT0) * ux, vT0 + (vT1 - vT0) * uy);
          } else uv.setXY(i, (tx - A.x0) / AW, (ty - A.y0) / AD);
        } else uv.setXY(i, 0.5, 0.72);
      }
      uv.needsUpdate = true;
      return g.index ? g.toNonIndexed() : g;
    });
  })();
  const apron = new THREE.Mesh(merge(apronPartsGeo), M.apron);
  apronPartsGeo.forEach((g) => g.dispose());
  apron.name = 'apron'; apron.receiveShadow = true; scene.add(apron);
  const addMerged = (list, mat, cast = true) => { if (!list.length) return null; const m = new THREE.Mesh(merge(list.map((g) => g.index ? g.toNonIndexed() : g)), mat); m.castShadow = cast; m.receiveShadow = true; scene.add(m); return m; };
  addMerged(geo.wood, M.wood); addMerged(geo.chrome, M.chrome); addMerged(geo.steel, M.steel); addMerged(geo.rubber, M.rubber);
  addMerged(geo.gate, M.gate); addMerged(geo.rampEdge, M.rampEdge, false); addMerged(geo.brass, M.lacquerTop); addMerged(geo.railCap, M.railCap); addMerged(geo.wire, M.wireChrome); addMerged(geo.rollWire, M.rollWire); addMerged(geo.gold, M.gold); addMerged(geo.amber, M.amberLip, false); addMerged(geo.blade, M.blade); addMerged(geo.flange, M.flange); addMerged(geo.bladeTop, M.bladeTop); addMerged(geo.blackRubber, M.blackRubber);
  const ribbon = addMerged(geo.rampRibbon, M.rampWall, false); if (ribbon) ribbon.renderOrder = 2; addMerged(geo.rampLip, M.rampLip, false);
  const rampMesh = addMerged(geo.ramp, M.rampPlastic, false); if (rampMesh) rampMesh.renderOrder = 2;

  // ------------------------------------------------------------------------------------------- models
  await step(0.75);
  const glowMats = [];
  // the toys' materials: one of each for the whole table, except those the game lights or paints part by part. Chrome is a finish of its own on each toy.
  const DYNAMIC = /glass_lit|neon|^(bumper_body|bumper_cap|sign_panel|flipper_body|beacon)$/, sharedMats = new Map(), toys = { parts: 0, mats: new Set(), names: new Set() }, toyMats = new Map();
  const matFor = (model, m) => {
    const own = DYNAMIC.test(m.name), key = `${m.name === 'chrome' ? model : ''} ${m.name} ${m.vertexColors}`;
    if (own || !sharedMats.has(key)) { const c = own ? m.clone() : m; finish(c, model); toys.mats.add(c); if (!toyMats.has(model + ' ' + m.name)) toyMats.set(model + ' ' + m.name, c); if (own) return c; sharedMats.set(key, c); }
    return sharedMats.get(key);
  };
  // W3-S3-16 / W3-S2-08: a toy's material is as toys.py authored it, plus its TOY_FINISH row (by name, then "<model> <name>"), caching immutable glow bases
  const finish = (m, model) => applyToyFinish(m, model, { decals, glow: glowMats, color: (v) => new THREE.Color(v) });
  const place = (name, x, y, h, rotY, scale = 1000) => {
    const src = models[name];
    if (!src) return null;
    const o = src.clone(true); toys.names.add(name);
    o.scale.setScalar(scale);
    o.position.copy(P(x, y, h)); o.rotation.y = rotY;
    o.traverse((n) => {
      if (!n.isMesh) return;
      n.castShadow = true; n.receiveShadow = true;
      n.material = matFor(name, n.material); toys.parts++;
    });
    scene.add(o);
    return o;
  };
  // bathhouses behind their targets, facing the field
  // a model's front faces local +Z; facing sim direction (fx, fy) means rotation.y = atan2(fx, -fy)
  const face = (fx, fy) => Math.atan2(fx, -fy);
  const houses = [];   // {lamp, o, glass}: a bathhouse, its insert and its lit windows
  for (const t of targets) {
    const nm = t.name && t.name.startsWith('bh') ? t.name.slice(2).toLowerCase() : null;
    if (!nm) continue;
    const s = T.segs[t.seg];
    let nx = s.nx, ny = s.ny; if (ny < 0) { nx = -nx; ny = -ny; }  // back = up the table
    // W3-S3-01: unstretched, standing on the Row's curb (toys.py draws the houses tall enough to read from the player's camera; they were stretched
    // 1.72 times upward here, 900 by 1550, and sunk 2.2 mm into the floor, their stoops with them)
    const bh = place('bh_' + nm, (s.ax + s.bx) / 2 + nx * ROW_CURB.house, (s.ay + s.by) / 2 + ny * ROW_CURB.house, ROW_CURB.h, face(-nx, -ny), 900);
    if (bh) houses.push({ lamp: t.name, o: bh, glass: [], at: [(s.ax + s.bx) / 2 + nx * 7, (s.ay + s.by) / 2 + ny * 7], angle: Math.atan2(s.by - s.ay, s.bx - s.ax) });
  }
  // the curb: one stone slab along each bank, under its houses, between the targets and the painted Promenade behind them
  const curbMat = new THREE.MeshStandardMaterial({ color: '#b5a685', roughness: 0.85, metalness: 0 });
  const curbs = rowCurbs(T).map((c) => { const m = new THREE.Mesh(new THREE.BoxGeometry(c.len, ROW_CURB.h, c.depth), curbMat); m.name = 'row-curb'; m.position.copy(P(c.x, c.y, ROW_CURB.h / 2)); m.rotation.y = c.angle; m.castShadow = m.receiveShadow = true; scene.add(m); return m; });
  // W3-S3-02: the hero toys' seats (hardware.js): the tower's mossy rock and the Peak Trail, the Arlington's stone terrace, a tufa terrace round
  // each bumper. Low slabs with a soft edge, coloured by vertex (stone on the sides, moss, limestone or tufa on top), no pictures.
  const seats = (() => {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 }), cA = new THREE.Color(), cB = new THREE.Color(), moss = new THREE.Color('#4f6a33');
    const shape = (pts, at = P) => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => { const v = at(x, y); i ? s.lineTo(v.x, -v.z) : s.moveTo(v.x, -v.z); }); s.closePath(); return s; };
    const slab = (shp, h, z0 = 0, bv = 0.45) => { bv = Math.min(bv, h / 3); const g = new THREE.ExtrudeGeometry(shp, { depth: h - 2 * bv, bevelEnabled: bv > 0, bevelSize: bv, bevelThickness: bv, bevelOffset: -bv, bevelSegments: 1, curveSegments: 4 }); g.rotateX(-Math.PI / 2); g.translate(0, z0 + bv, 0); return g; };
    const paint = (g, top, side, mossy = 0) => {   // sides `side`, faces looking up `top`, with patches of moss where `mossy`
      const p = g.attributes.position, n = g.attributes.normal, c = new Float32Array(p.count * 3); cA.set(top); cB.set(side);
      for (let i = 0; i < p.count; i++) {
        const q = cB.clone().lerp(cA, Math.max(0, Math.min(1, (n.getY(i) - 0.3) / 0.5))), x = p.getX(i), z = p.getZ(i);
        if (mossy && n.getY(i) > 0.5) q.lerp(moss, mossy * (0.5 + 0.5 * Math.sin(x * 0.83 + 1.3) * Math.cos(z * 0.61)));
        c.set([q.r, q.g, q.b], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g;
    };
    const mesh = (geos, name) => { const m = new THREE.Mesh(merge(geos), mat); m.name = name; m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
    const R = TOWER_ROCK, [t0] = R.tiers;
    const rock = mesh([...R.tiers.map((t, i) => paint(slab(shape(t.pts), t.h - (i ? R.tiers[i - 1].h : 0), i ? R.tiers[i - 1].h : 0, 0.6), '#8b8577', '#6d685f', 0.5)),
      paint(slab(shape(trailOutline()), R.trail.h, t0.h, 0), '#c9b38a', '#c9b38a'),
      ...R.boulders.map(([x, y, r]) => { const g = new THREE.SphereGeometry(r, 7, 4).toNonIndexed(); g.scale(1, 0.75, 1); g.computeVertexNormals(); const m = P(x, y, t0.h + r * 0.3); g.translate(m.x, m.y, m.z); g.deleteAttribute('uv'); return paint(g, '#938d80', '#6c675f'); })].map((g) => { if (g.attributes.uv) g.deleteAttribute('uv'); return g; }), 'seat-tower');
    const A = ARL_TERRACE, terrace = mesh([paint(slab(shape(A.pts), A.h, 0, 0.35), '#c4b999', '#9d927c')], 'seat-arlington');
    // a collar is one ring round its bumper's middle, swept through a profile: a flat inner step, a slope down, a lower lobed step, its edge
    const C = BUMPER_COLLAR, N = 48, rim = new THREE.Color('#cdc7b8'), tufa = new THREE.Color('#a29d90');
    const collars = bumpers.map((b, k) => {
      const pos = [], col = [], idx = [], c = new THREE.Color();
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2, e = collarEdge(a, k);
        [[C.inner, C.h], [C.step - 0.35, C.h], [C.step, C.h - 0.35], [C.step + 0.3, C.low], [e - 0.4, C.low], [e - 0.15, C.low - 0.4], [e, 0]].forEach(([r, z], j) => {
          pos.push(Math.cos(a) * r, z, -Math.sin(a) * r);
          c.copy(j < 3 ? rim : tufa); if (j > 2 && j < 5) c.lerp(moss, 0.35 * (0.5 + 0.5 * Math.sin(a * 5 + k * 2)));
          col.push(c.r, c.g, c.b);
        });
      }
      for (let i = 0; i < N; i++) for (let j = 0; j < 6; j++) { const a = i * 7 + j, q = ((i + 1) % N) * 7 + j; idx.push(a, a + 1, q, q, a + 1, q + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat); m.name = 'seat-bumper'; m.castShadow = m.receiveShadow = true; m.position.copy(P(b.x, b.y, 0)); scene.add(m); return m;
    });
    return { rock, terrace, collars };
  })();
  // landmarks sized to read from the player's camera: the tower stands in the dead area right of the ramp mouth,
  // the Arlington's twin towers rise twice as tall behind the lock, the Vapors sign is enlarged over its scoop
  const TW = TOYS.tower, tw = place('tower', TW.x, TW.y, 0, 0, TW.scale[0]);
  const twParts = tw ? ['tower_mast1', 'tower_mast2', 'tower_mast3', 'tower_deck', 'tower_beacon'].map((n) => tw.getObjectByName(n)) : [], twAt = twParts.map((o) => o.position.y), twDeck = twParts[3];
  const beaconMats = []; if (tw) twParts[4].traverse((n) => { if (n.isMesh) { n.material.emissive = new THREE.Color('#ffb347'); beaconMats.push(n.material); } });
  // W1-S5-03: overhead additive summit crown/deck glow so Mountain Tower Levels 0-3 read clearly from the top-down play camera
  const towerHalo = tw ? new THREE.Mesh(new THREE.PlaneGeometry(42, 42), new THREE.MeshBasicMaterial({ map: soft, color: new THREE.Color('#ffbe52').multiplyScalar(1.35), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })) : null;
  if (towerHalo) { towerHalo.rotation.x = -Math.PI / 2; towerHalo.position.copy(P(TW.x, TW.y, 102)); towerHalo.renderOrder = 1; towerHalo.visible = false; scene.add(towerHalo); }
  const ar = place('arlington', CX, 766, 0, 0, 820); if (ar) ar.scale.set(...MODE_ART.arlSize);
  // their lit windows follow the game (below), not the shared shimmer
  const glassOf = (o) => { const out = []; if (o) o.traverse((n) => { if (n.isMesh) for (const m of (Array.isArray(n.material) ? n.material : [n.material])) if (/glass_lit/.test(m.name)) { out.push(m); const i = glowMats.findIndex((e) => e.m === m); if (i >= 0) glowMats.splice(i, 1); } }); return out; };
  const towerGlass = glassOf(tw), arlGlass = glassOf(ar);
  for (const h of houses) h.glass = glassOf(h.o);
  const prog = { tower: 0, arl: 0, wash: 0, lock: LOCK_LAMP.standby, towerLevel: -1, arlLevel: -1 };   // eased values: the tower's level (0 to 3) and the windows' glow
  { const fx = 2 * CX - 177.5 - VAP.x, fy = 110 - VAP.y, L = Math.hypot(fx, fy);
    place('vapors', VAP.x - (fx / L) * TOYS.vapors.back, VAP.y - (fy / L) * TOYS.vapors.back, 0, face(fx / L, fy / L), TOYS.vapors.scale[0]); }
  const bumperObjs = bumpers.map((c) => {
    const o = place('bumper', c.x, c.y, 0, 0, 1000 * (c.r / 25));
    if (o) return { c, o };
    const g = new THREE.Group(); const body = new THREE.Mesh(new THREE.CylinderGeometry(c.r * 0.72, c.r * 0.72, 22, 24), new THREE.MeshStandardMaterial({ color: '#ff5aa0', emissive: '#ff2a80', emissiveIntensity: 0.6, roughness: 0.3 }));
    body.position.y = 13; const cap = new THREE.Mesh(new THREE.CylinderGeometry(c.r, c.r, 6, 28), new THREE.MeshStandardMaterial({ color: '#fff4dc', roughness: 0.3 })); cap.position.y = 27;
    g.add(body, cap); g.position.copy(P(c.x, c.y, 0)); scene.add(g); glowMats.push(Object.freeze({ m: body.material, base: body.material.emissiveIntensity })); return { c, o: g };
  });
  for (const b of bumperObjs) {
    b.mats = []; b.skirt = b.o.getObjectByName('bumper_skirt'); b.body = []; b.emblem = CAP_EMBLEMS[bumperObjs.indexOf(b) % CAP_EMBLEMS.length];
    b.o.traverse((n) => { if (n.isMesh && n.material.name === 'bumper_cap') { const m = decals.caps[CAP_EMBLEMS.indexOf(b.emblem)]; n.material.map = m; n.material.emissiveMap = m; b.cap = n.material; } });   // its own cap (W3-S1-04 / W3-S5-07)
    b.o.traverse((n) => { if (n.isMesh) for (const m of [].concat(n.material)) if (m.name === 'bumper_body') b.body.push(m); });   // its own (DYNAMIC): the springs' colour (W3-S2-02)
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(b.c.r * 3.4, b.c.r * 3.4), new THREE.MeshBasicMaterial({ map: soft, color: new THREE.Color('#ffd090').multiplyScalar(1.4), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.copy(P(b.c.x, b.c.y, BUMPER_COLLAR.h + 0.3)); scene.add(ring); b.ring = ring;   // over its tufa collar (W3-S3-02), which would hide the flare's brightest ring
  } bumperObjs.forEach((b) => b.o.traverse((n) => { if (n.isMesh) (Array.isArray(n.material) ? n.material : [n.material]).forEach((m) => { if (m.emissive && m.emissive.getHex() && m.emissiveIntensity > 0) b.mats.push(m); }); }));   // its lit body, and not what it shares with the others
  // flippers
  const flipperObjs = T.flippers.map((f) => {
    let o = place('flipper', f.x, f.y, 0, f.rest, 1000);
    if (o && f.side === 'R') o.traverse((n) => { if (n.isMesh && n.material.name === 'flipper_body') n.material.map = decals.flipperR; });   // it lies the other way round: its lettering is turned to read
    if (!o) {
      o = new THREE.Group();
      const shp = new THREE.Shape(); const n = 16;
      for (let i = 0; i <= n; i++) { const a = Math.PI / 2 + (i / n) * Math.PI; shp.lineTo(Math.cos(a) * f.r0, Math.sin(a) * f.r0); }
      for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + (i / n) * Math.PI; shp.lineTo(f.len + Math.cos(a) * f.r1, Math.sin(a) * f.r1); }
      const g = new THREE.ExtrudeGeometry(shp, { depth: 11, bevelEnabled: true, bevelSize: 1, bevelThickness: 1, bevelSegments: 2 }); g.rotateX(Math.PI / 2); g.translate(0, 12, 0);
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.35 })); m.castShadow = true; o.add(m);
      o.position.copy(P(f.x, f.y, 0)); scene.add(o);
    }
    return o;
  });
  // spinner
  const spinner = place('spinner', TOYS.spinner.x, TOYS.spinner.y, 0, 0, TOYS.spinner.scale[0]);
  const spinPlate = spinner ? spinner.getObjectByName('spinner_plate') : null;
  const unplaced = modChk.required.filter((k) => !toys.names.has(k));
  if (unplaced.length || houses.length !== BATHHOUSES.length || Object.keys(artPlanes).length !== Object.keys(MODE_ART.map).length) {
    throw fail3d([unplaced.length || houses.length !== BATHHOUSES.length ? 'models.js' : 'art'], 'incomplete placement', parsedN, toys.names.size);
  }
  // W3-S4-04: every toy is placed. The parsed models go (their clones share geometry and materials with the scene, which dispose() frees), and so
  // does the packs' text the page still holds
  for (const k of Object.keys(models)) delete models[k];
  letGoOfPacks();
  let spinAngle = 0, spinVel = 0;
  const spinSt = { angle: 0, vel: 0 };   // spinnerStep's scratch (no allocation a frame)
  const gateFall = { at: -1, from: 0 };   // W4-S1-01: when the lane gate began to fall shut (view clock) and from what angle
  let lastPlungerVis = 0;
  const CAP_STEPS = 12; let capShown = 0, capCompactShown = false, capCssPx = 0;   // bumper cap heat (twelfths 100 F to 143 F) & compact phone mode (W3-S5-07)
  const syncCapScale = (w, h) => {
    const b0 = bumperObjs[0];
    if (!b0 || w <= 0 || h <= 0) return;
    camera.updateMatrixWorld();
    const c0 = P(b0.c.x, b0.c.y, 28).project(camera), c1 = P(b0.c.x + b0.c.r, b0.c.y, 28).project(camera);
    capCssPx = +(Math.hypot((c1.x - c0.x) * w * 0.5, (c1.y - c0.y) * h * 0.5) * 2).toFixed(2);
    const compact = capCssPx > 0 && capCssPx < CAP_COMPACT_PX;
    if (compact !== capCompactShown) { capCompactShown = compact; decals.repaintCap(thermal(capShown / CAP_STEPS).cap, capCompactShown); }
  };
  // plunger (W3-S4-09): a brass strike plate across the lane at the cabinet's front, the rod from it to the tip, and a spring round the rod that the
  // pull squeezes against the plate; the rod is a unit long and stretched to its span each frame, the spring is made at its length at rest and
  // squeezed to its span (its coil's pitch shortens), so neither passes y 0
  const plX = (T.plunger.x0 + T.plunger.x1) / 2, PP = PLUNGER.plate, nm = (o, name) => { o.name = name; return o; };
  const plungerRod = new THREE.Mesh(new THREE.CylinderGeometry(PLUNGER.rod, PLUNGER.rod, 1, 16), M.chrome); plungerRod.rotation.x = Math.PI / 2; scene.add(plungerRod);
  const plungerTip = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, PLUNGER.tip, 20), M.blackRubber); plungerTip.rotation.x = Math.PI / 2; scene.add(plungerTip);
  const plungerSpring = (() => {
    const { r, turns } = PLUNGER.spring, n = turns * 16, pts = [], rest = plungerSpan(T.plunger, 0).len - 2 * PLUNGER.spring.wire;   // the wire's ends inside the span
    for (let i = 0; i <= n; i++) { const a = (i / 16) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, (i / n - 0.5) * rest, Math.sin(a) * r)); }
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, PLUNGER.spring.wire, 6, false);
    const m = nm(new THREE.Mesh(g, M.chrome), 'plunger-spring'); m.rotation.x = Math.PI / 2; m.castShadow = true; scene.add(m); return m;
  })();
  const plungerPlate = nm(new THREE.Mesh(new THREE.BoxGeometry(PP.w, PP.h, PP.t), M.lacquerTop), 'plunger-plate');
  plungerPlate.position.copy(P(plX, PP.y + PP.t / 2, PP.h / 2)); plungerPlate.castShadow = plungerPlate.receiveShadow = true; scene.add(plungerPlate);
  // W3-S1-05: the housing's brass collar on the plate's back, round the rod and the spring's first turn (its wide end on the plate)
  const PC = PLUNGER.collar, plungerCollar = nm(new THREE.Mesh(new THREE.CylinderGeometry(PC.r0, PC.r1, PC.len, 24), M.lacquerTop), 'plunger-collar');
  plungerCollar.rotation.x = Math.PI / 2; plungerCollar.position.copy(P(plX, PP.y + PP.t + PC.len / 2, PLUNGER.z)); plungerCollar.castShadow = plungerCollar.receiveShadow = true; scene.add(plungerCollar);
  // the kickers (W3-S4-09): a brass plate in each outlane's floor; it and a flasher light up when it gives a ball back
  const kickers = kickerAt(T).map((k) => {
    const mat = new THREE.MeshStandardMaterial({ color: '#c9a23f', roughness: 0.35, metalness: 0.85, envMapIntensity: 0.6, emissive: new THREE.Color('#ffb24a'), emissiveIntensity: 0 });
    const o = nm(new THREE.Mesh(new THREE.BoxGeometry(KICKER.w, KICKER.h, KICKER.len), mat), 'kicker' + k.side);
    o.position.copy(P(k.x, k.y, KICKER.h / 2)); o.receiveShadow = true; scene.add(o);
    return { ...k, o, mat, glow: 0 };
  });
  // every metal on the table, the toys' as well (the ball keeps its own reflection on every tier, so it is left as it is), and its Low finish
  scene.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m !== M.ball && m.metalness >= LOW_METAL.at && !metals.some((e) => e.m === m)) {
    const hsl = m.color.getHSL({}, THREE.SRGBColorSpace), low = m.color.clone().setHSL(hsl.h, hsl.s, Math.max(hsl.l, Math.min(LOW_METAL.max, hsl.l + LOW_METAL.lift)), THREE.SRGBColorSpace);
    metals.push({ m, metalness: m.metalness, color: m.color.clone(), low });
  } });
  // W3-S2-01: Low draws no clearcoat. A coat is a second shine over the colour, and Low has no room to shine back: it only cost a second specular
  // pass on the scene's lacquer and plastics and on the toys that bring one in their models (the Arlington's tiles, the bumpers' caps, the flippers).
  // Every other tier draws them as built.
  scene.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.isMeshPhysicalMaterial && m.clearcoat > 0 && !coats.some((e) => e.m === m)) coats.push({ m, clearcoat: m.clearcoat }); });
  if (!coats.some((e) => e.m === pfMat)) coats.push({ m: pfMat, clearcoat: pfMat.clearcoat });   // the painting's, whichever tier it was built on
  applyMaterials();

  // ------------------------------------------------------------------------------------------- contact shadows
  // W3-S2-03: each spot is as dark as what stands on it (its `d`: 0.75 under a pop bumper down to 0.45 under a sling's plastic), carried per instance
  // into its alpha; every spot was drawn at 0.85, a post as black as a bumper. A flipper's spot is a child of the flipper and swings with the bat
  // (it lay where the bat rests, whatever the bat did), its offset toward the light kept as the bat turns (flipperShadow, each frame).
  const contact = (() => {
    const spots = [];   // [x, y, w, h, rot, darkness]
    for (const c of T.circles) if (c.mask & LAYER.FIELD) spots.push([c.x + 3, c.y - 3, c.r * (c.kind === K.BUMPER ? 3.0 : 3.2), c.r * (c.kind === K.BUMPER ? 3.0 : 3.2), 0, c.kind === K.BUMPER ? 0.75 : 0.5]);
    for (const t of targets) { const s = T.segs[t.seg]; let nx = s.nx, ny = s.ny; if (ny < 0) { nx = -nx; ny = -ny; } spots.push([(s.ax + s.bx) / 2 + nx * 9, (s.ay + s.by) / 2 + ny * 9, 36, 30, Math.atan2(s.by - s.ay, s.bx - s.ax), 0.7]); }
    for (const n of ['slingBodyL', 'slingBodyR']) { const pts = T.spec.walls.find((w) => w.name === n).pts; const cx = pts.reduce((a, q) => a + q[0], 0) / pts.length, cy = pts.reduce((a, q) => a + q[1], 0) / pts.length; spots.push([cx + 3, cy - 4, 70, 140, 0.3 * (n.endsWith('L') ? -1 : 1), 0.45]); }
    spots.push([CX, 772, 64, 34, 0, 0.6], [458, 487, 44, 44, 0, 0.6], [VAP.x, VAP.y + 6, 60, 46, 0.25, 0.5]);
    const sg = new THREE.PlaneGeometry(1, 1); sg.rotateX(-Math.PI / 2);
    const dark = new THREE.InstancedBufferAttribute(new Float32Array(spots.map((s) => s[5])), 1); sg.setAttribute('aDark', dark);
    const mat = new THREE.MeshBasicMaterial({ map: soft, color: '#000000', transparent: true, opacity: 1, depthWrite: false });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = 'attribute float aDark;\nvarying float vDark;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vDark = aDark;');
      sh.fragmentShader = 'varying float vDark;\n' + sh.fragmentShader.replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\n  diffuseColor.a *= vDark;');
    };
    mat.customProgramCacheKey = () => 'contact-dark';
    const sm = new THREE.InstancedMesh(sg, mat, spots.length);
    spots.forEach(([x, y, w, h, r], i) => { sm.setMatrixAt(i, new THREE.Matrix4().compose(P(x, y, 0.25), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, r, 0)), new THREE.Vector3(w, 1, h))); });
    sm.renderOrder = 0; sm.frustumCulled = false; scene.add(sm);
    return { sm, dark };
  })();
  const FLIP_SHADOW = { d: 0.5, along: 0.45, w: 1.4, h: 34, light: [3, -4] };   // as dark as a post's; its middle `along` the bat, `w` bats long, `h` mm wide, moved toward the light
  const flipShadowMat = new THREE.MeshBasicMaterial({ map: soft, color: '#000000', transparent: true, opacity: FLIP_SHADOW.d, depthWrite: false });
  const flipShadowGeo = new THREE.PlaneGeometry(1, 1); flipShadowGeo.rotateX(-Math.PI / 2);
  const flipShadows = flipperObjs.map((o, i) => {
    const f = T.flippers[i], m = new THREE.Mesh(flipShadowGeo, flipShadowMat); m.name = 'flipper-shadow'; m.renderOrder = 0;
    m.scale.set(f.len * FLIP_SHADOW.w / o.scale.x, 1 / o.scale.y, FLIP_SHADOW.h / o.scale.z); o.add(m); return m;
  });
  // the spot in the bat's own frame: along the bat, plus the light's offset (table mm) turned back by the bat's angle so it stays toward the light
  function flipperShadow(i, a) {
    const o = flipperObjs[i], f = T.flippers[i], [lx, ly] = FLIP_SHADOW.light, c = Math.cos(a), s = Math.sin(a);
    flipShadows[i].position.set((f.len * FLIP_SHADOW.along + lx * c + ly * s) / o.scale.x, 0.25 / o.scale.y, (lx * s - ly * c) / o.scale.z);
  }
  T.flippers.forEach((f, i) => flipperShadow(i, f.rest));

  await step(0.9);
  // ------------------------------------------------------------------------------------------- lamps (glowing inserts)
  // one instanced mesh per insert shape (unit size, scaled per lamp) and one for every halo: a handful of draw calls
  // instead of two per lamp. Brightness rides in the instance colour (HDR above 1 blooms).
  const lampInst = [];   // {mesh, k, mi} per lamp
  const lampBase = lamps.map((l) => new THREE.Color(l.color));
  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpS = new THREE.Vector3(), tmpC = new THREE.Color();
  const byShape = {};
  lamps.forEach((l, i) => (byShape[l.shape] ||= []).push(i));
  // W2-S3-01: dark recessed star socket over each brass kicker plate so armed and spent stars stay framed above brass and below moving steel
  const kickLamps = lamps.filter((l) => l.group === 'kick');
  const kickSockets = (() => {
    if (!kickLamps.length) return null;
    const g = new THREE.ShapeGeometry(shapeOf(THREE, 'star', KICK_SOCKET.socketScale)); g.rotateX(-Math.PI / 2);
    const mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: KICK_SOCKET.keyColor, transparent: true, opacity: 1, blending: THREE.NormalBlending, depthWrite: false, toneMapped: false }), kickLamps.length);
    kickLamps.forEach((l, k) => {
      tmpQ.setFromEuler(tmpE.set(0, l.angle, 0)); tmpS.set(l.size, 1, l.size);
      mesh.setMatrixAt(k, tmpM.compose(P(l.x, l.y, KICK_SOCKET.socketZ), tmpQ, tmpS));
    });
    mesh.renderOrder = 0.9; mesh.frustumCulled = false; scene.add(mesh);
    return mesh;
  })();
  const lampMeshes = [];
  for (const [shp, idx] of Object.entries(byShape)) {
    const g = new THREE.ShapeGeometry(shapeOf(THREE, shp, 1)); g.rotateX(-Math.PI / 2);
    const mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), idx.length);
    const mi = lampMeshes.length;
    lampMeshes.push(mesh);
    idx.forEach((li, k) => {
      const l = lamps[li];
      tmpQ.setFromEuler(tmpE.set(0, l.angle, 0)); tmpS.set(l.size, 1, l.size);
      mesh.setMatrixAt(k, tmpM.compose(P(l.x, l.y, l.group === 'kick' ? KICK_SOCKET.fillZ : 0.35), tmpQ, tmpS));
      mesh.setColorAt(k, tmpC.copy(lampBase[li]).multiplyScalar(0.1));
      lampInst[li] = { mesh, k, mi };
    });
    mesh.renderOrder = 1; mesh.frustumCulled = false; scene.add(mesh);
  }
  const lampGainCache = new Float32Array(lamps.length).fill(-1);
  const haloGainCache = new Float32Array(lamps.length).fill(-1);
  const rimOnCache = new Int8Array(lamps.length).fill(-1);
  const lampMeshDirty = new Uint8Array(lampMeshes.length);
  // S2-10 / W5-S5-03 / W4-S3-05: steady NormalBlending rim + dark keyline above halos; hidden scales to 0
  const RIM_LIT = 0.55, rimInst = [], rimBase = [], rimMeshes = [], ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);
  const rimBand = (shp, r0, r1, hex) => {
    const sh = shapeOf(THREE, shp, r1); sh.holes.push(new THREE.Path(shapeOf(THREE, shp, r0).getPoints()));
    let rg = new THREE.ShapeGeometry(sh); if (rg.index) { const ni = rg.toNonIndexed(); rg.dispose(); rg = ni; }
    rg.rotateX(-Math.PI / 2); tmpC.set(hex);
    const n = rg.attributes.position.count * 3, col = new Float32Array(n);
    for (let j = 0; j < n; j += 3) { col[j] = tmpC.r; col[j + 1] = tmpC.g; col[j + 2] = tmpC.b; }
    rg.setAttribute('color', new THREE.BufferAttribute(col, 3)); return rg;
  };
  for (const [shp, idx] of Object.entries(byShape)) {
    const L = LIT_RIM, parts = [rimBand(shp, ...L.innerKey, L.keyColor), rimBand(shp, ...L.rim, L.rimColor), rimBand(shp, ...L.outerKey, L.keyColor)];
    const g = merge(parts); parts.forEach((p) => p.dispose());
    const mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true, transparent: true, opacity: L.opacity, blending: THREE.NormalBlending, depthWrite: false, toneMapped: false }), idx.length);
    const mi = rimMeshes.length;
    idx.forEach((li, k) => {
      const l = lamps[li];
      tmpQ.setFromEuler(tmpE.set(0, l.angle, 0)); tmpS.set(l.size, 1, l.size);
      rimBase[li] = tmpM.compose(P(l.x, l.y, l.group === 'kick' ? KICK_SOCKET.rimZ : 0.36), tmpQ, tmpS).clone();
      mesh.setMatrixAt(k, ZERO_M);
      mesh.setColorAt(k, tmpC.setRGB(0, 0, 0));
      rimInst[li] = { mesh, k, mi };
    });
    mesh.renderOrder = L.renderOrder; mesh.frustumCulled = false; mesh.visible = false; scene.add(mesh); rimMeshes.push(mesh);
  }
  const rimMeshDirty = new Uint8Array(rimMeshes.length);
  // W2-S5-02: steady dark-backed scoop throat contour when Valley collect is armed (independent of rim setting and arrow blink phase)
  const vapHole = T.holes.find((h) => h.name === 'vapors') || null;
  const scoopCollect = (() => {
    if (!vapHole) return null;
    const V = VALLEY_COLLECT_RING, r = vapHole.r;
    const parts = [rimBand('circle', r + V.rIn, r + V.rMid, V.dark), rimBand('circle', r + V.rMid, r + V.rMid2, V.light), rimBand('circle', r + V.rMid2, r + V.rOut, V.dark)];
    const g = merge(parts); parts.forEach((p) => p.dispose());
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true, transparent: true, opacity: 1, blending: THREE.NormalBlending, depthWrite: false, toneMapped: false }));
    m.position.copy(P(vapHole.x, vapHole.y, V.z)); m.renderOrder = 3; m.frustumCulled = false; m.visible = false; scene.add(m);
    return m;
  })();
  // W2-P-N02: steady dark-backed nested arrow detail on both arrowLock and arrowVapors while multiballRescueActive(G) holds
  const rescueLamps = ['arrowLock', 'arrowVapors'].map((n) => lamps.find((l) => l.name === n)).filter(Boolean);
  const rescueMarks = (() => {
    if (!rescueLamps.length) return null;
    const R = RESCUE_MARK, parts = [rimBand('arrow', ...R.innerKey, R.dark), rimBand('arrow', ...R.band, R.light), rimBand('arrow', ...R.outerKey, R.dark)];
    const g = merge(parts); parts.forEach((p) => p.dispose());
    const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true, transparent: true, opacity: 1, blending: THREE.NormalBlending, depthWrite: false, toneMapped: false });
    const grp = new THREE.Group();
    for (const l of rescueLamps) {
      const m = new THREE.Mesh(g, mat);
      m.position.copy(P(l.x, l.y, R.z)); m.rotation.y = l.angle; m.scale.set(l.size, 1, l.size);
      m.renderOrder = 3; m.frustumCulled = false; grp.add(m);
    }
    grp.visible = false; scene.add(grp);
    return grp;
  })();
  // W6-S4-01: the wanted Row houses' rest pads and gold under-rings (ROW_PAD), one instanced mesh each, hidden while no house is wanted
  const rowLamps = BATHHOUSES.map((h) => lamps.find((l) => l.name === 'bh' + h));
  const rowPad = (() => {
    // the pad is a disc of vertex colours, not a texture (CD-WF3-03 keeps the 64 px canvases to the soft disc and the flasher's glow): the rest's
    // near-black, its alpha (MODE_ART.rest[0]) at the middle, 0.7 of it at 0.55 of the radius and none at the edge, as MODE_ART.rest's gradient stops are
    const a = ROW_PAD.alpha, N = 32, pos = [0, 0, 0], col = [], idx = [], dark = new THREE.Color(ROW_PAD.dark);
    col.push(dark.r, dark.g, dark.b, a);
    for (const [rad, al] of [[0.5 * 0.55, a * 0.7], [0.5, 0]]) for (let i = 0; i < N; i++) { const q = (i / N) * Math.PI * 2; pos.push(Math.cos(q) * rad, 0, Math.sin(q) * rad); col.push(dark.r, dark.g, dark.b, al); }
    for (let i = 0; i < N; i++) { const j = (i + 1) % N; idx.push(0, 1 + j, 1 + i, 1 + i, 1 + j, 1 + N + i, 1 + j, 1 + N + j, 1 + N + i); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 4)); geo.setIndex(idx);
    const pads = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }), rowLamps.length);
    const r = rowLamps[0].size, hw = r * 0.45, [i0, i1] = ROW_PAD.ring;   // the Row's inserts are one size (lamps.js), a rect 2r by 0.9r
    const box = (a, b) => { const q = new THREE.Shape(); q.moveTo(-a, -b); q.lineTo(a, -b); q.lineTo(a, b); q.lineTo(-a, b); q.closePath(); return q; };
    const band = box(r + i1, hw + i1); band.holes.push(new THREE.Path(box(r + i0, hw + i0).getPoints()));
    const rg = new THREE.ShapeGeometry(band); rg.rotateX(-Math.PI / 2);
    const rings = new THREE.InstancedMesh(rg, new THREE.MeshBasicMaterial({ color: ROW_PAD.gold, transparent: true, opacity: ROW_PAD.ringOpacity, depthWrite: false, toneMapped: false }), rowLamps.length);
    const hintRings = new THREE.InstancedMesh(rg, new THREE.MeshBasicMaterial({ color: ROW_HINT_TAG.ring, transparent: true, opacity: ROW_HINT_TAG.ringOpacity, depthWrite: false, toneMapped: false }), rowLamps.length);
    const padAt = [], ringAt = [];
    rowLamps.forEach((l, k) => {
      tmpQ.setFromEuler(tmpE.set(0, l.angle, 0));
      padAt[k] = new THREE.Matrix4().compose(P(l.x, l.y, 0.28), tmpQ, tmpS.set(2 * l.size * ROW_PAD.pad[0], 1, 2 * l.size * ROW_PAD.pad[1]));
      ringAt[k] = new THREE.Matrix4().compose(P(l.x, l.y, 0.32), tmpQ, tmpS.set(1, 1, 1));
      pads.setMatrixAt(k, ZERO_M); rings.setMatrixAt(k, ZERO_M); hintRings.setMatrixAt(k, ZERO_M);
    });
    pads.renderOrder = 0.6; rings.renderOrder = 0.8; hintRings.renderOrder = 0.8;
    pads.frustumCulled = rings.frustumCulled = hintRings.frustumCulled = false;
    pads.visible = rings.visible = hintRings.visible = false;
    scene.add(pads); scene.add(rings); scene.add(hintRings);
    return { pads, rings, hintRings, padAt, ringAt, mask: 0, hintMask: 0 };
  })();
  // the lake: a tiling pattern of soft streaks of light (whole numbers of waves, so it tiles) scrolled over the pool under a soft oval mask
  const ripple = [];
  {
    const lk = AMBIENT.lake, N = 128, c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d'), im = g.createImageData(N, N), TAU = Math.PI * 2;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N, a = Math.sin(TAU * (3 * u + v) + 1.7 * Math.sin(TAU * (u - 2 * v))), b = Math.sin(TAU * (2 * u - 3 * v) + 1.3 * Math.sin(TAU * (2 * u + v)));
      const w = Math.min(255, 255 * (0.7 * Math.pow(Math.max(0, a), 4) + 0.5 * Math.pow(Math.max(0, b), 5))), i = (y * N + x) * 4;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = w; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    const m = document.createElement('canvas'); m.width = m.height = 128; const mg = m.getContext('2d'), gr = mg.createRadialGradient(64, 64, 12, 64, 64, 64);
    gr.addColorStop(0, '#fff'); gr.addColorStop(1, '#000'); mg.fillStyle = gr; mg.fillRect(0, 0, 128, 128);
    const mask = new THREE.CanvasTexture(m), base = new THREE.CanvasTexture(c);
    const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
    for (const L of lk.layers) {
      const tex = base.clone(); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(L.repeat[0], L.repeat[1]); tex.needsUpdate = true;
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, alphaMap: mask, color: lk.color, transparent: true, opacity: lk.opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      mesh.position.copy(P((lk.x0 + lk.x1) / 2, (lk.y0 + lk.y1) / 2, 0.3)); mesh.scale.set(lk.x1 - lk.x0, 1, lk.y1 - lk.y0); mesh.renderOrder = 1; mesh.frustumCulled = false; scene.add(mesh);
      ripple.push({ mesh, tex, speed: L.speed });
    }
  }
  const haloGeo = new THREE.PlaneGeometry(1, 1); haloGeo.rotateX(-Math.PI / 2);
  const halos = new THREE.InstancedMesh(haloGeo, new THREE.MeshBasicMaterial({ map: soft, color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), lamps.length);
  const haloScaleByName = {};
  lamps.forEach((l, i) => {
    const hs = (DENSE_HALO_GROUPS.has(l.group) || DENSE_HALO_NAMES.has(l.name)) ? HALO_SCALE.dense : HALO_SCALE.base;
    haloScaleByName[l.name] = hs;
    tmpS.set(l.size * hs, 1, l.size * hs);
    halos.setMatrixAt(i, tmpM.compose(P(l.x, l.y, l.group === 'kick' ? KICK_SOCKET.haloZ : 0.5), tmpQ.identity(), tmpS));
    halos.setColorAt(i, tmpC.setRGB(0, 0, 0));
  });
  halos.renderOrder = 1; halos.frustumCulled = false; scene.add(halos);

  // the chase from the tower to the lock: soft golden lights along the way, drawn only while it runs
  const chaseAt = chasePath(lamps), chaseGold = new THREE.Color('#ffc94a');
  const chase = new THREE.InstancedMesh(haloGeo, new THREE.MeshBasicMaterial({ map: soft, color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), chaseAt.length);
  chaseAt.forEach(([x, y], i) => { tmpS.set(30, 1, 30); chase.setMatrixAt(i, tmpM.compose(P(x, y, 0.6), tmpQ.identity(), tmpS)); chase.setColorAt(i, tmpC.setRGB(0, 0, 0)); });
  chase.renderOrder = 1; chase.frustumCulled = false; chase.visible = false; scene.add(chase);
  // the glow over each bathhouse's roof
  const LH = LANDMARKS.house, houseGold = new THREE.Color('#ffbf4d');
  const roofs = new THREE.InstancedMesh(haloGeo, new THREE.MeshBasicMaterial({ map: soft, color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), Math.max(1, houses.length));
  houses.forEach((h, i) => { roofs.setMatrixAt(i, tmpM.compose(P(h.at[0], h.at[1], LH.h), tmpQ.setFromEuler(tmpE.set(0, h.angle, 0)), tmpS.set(LH.size[0], 1, LH.size[1]))); roofs.setColorAt(i, tmpC.setRGB(0, 0, 0)); });
  roofs.renderOrder = 2; roofs.frustumCulled = false; roofs.visible = houses.length > 0; scene.add(roofs);
  // the lamps on the lock's two posts, and the light they throw on the floor round them
  const lockAt = entries.filter((e) => e.lamp).map((e) => e.ball), lockGold = new THREE.Color('#ffbe5c');
  const lockLamps = new THREE.InstancedMesh(new THREE.SphereGeometry(ENTRY.ball, 14, 10), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), lockAt.length);
  const lockHalos = new THREE.InstancedMesh(haloGeo, new THREE.MeshBasicMaterial({ map: soft, color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), lockAt.length);
  lockAt.forEach(([x, y, z], i) => {
    lockLamps.setMatrixAt(i, tmpM.compose(P(x, y, z), tmpQ.identity(), tmpS.set(1, 1, 1))); lockLamps.setColorAt(i, lockGold);
    lockHalos.setMatrixAt(i, tmpM.compose(P(x, y, 0.55), tmpQ.identity(), tmpS.set(LOCK_LAMP.size, 1, LOCK_LAMP.size))); lockHalos.setColorAt(i, lockGold);
  });
  lockLamps.frustumCulled = lockHalos.frustumCulled = false; lockHalos.renderOrder = 1; scene.add(lockLamps, lockHalos);
  // the Arlington's roof lanterns and the wash of light over its roof
  const lanternGold = new THREE.Color('#ffbf4d'), lanternDark = new THREE.Color('#6b4f2a'), LM = LANDMARKS;
  const lanterns = new THREE.InstancedMesh(new THREE.SphereGeometry(LM.r, 12, 8), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), LM.lanterns.length);
  LM.lanterns.forEach(([dx, y, h], i) => { lanterns.setMatrixAt(i, tmpM.compose(P(CX + dx, y, h), tmpQ.identity(), tmpS.set(1, 1, 1))); lanterns.setColorAt(i, lanternDark); });
  lanterns.frustumCulled = false; lanterns.visible = !!ar; scene.add(lanterns);
  const wash = new THREE.Mesh(haloGeo, new THREE.MeshBasicMaterial({ map: soft, color: lanternGold, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  wash.scale.set(LM.wash.size[0], 1, LM.wash.size[1]); wash.position.copy(P(CX, LM.wash.at[0], LM.wash.at[1])); wash.renderOrder = 2; wash.visible = false; scene.add(wash);

  // ball reflections: the real table seen from mid-playfield (cube camera), not the studio environment
  const cubeSize = () => (Q.msaa ? 256 : 128);
  let cubeRT = new THREE.WebGLCubeRenderTarget(cubeSize(), { type: THREE.HalfFloatType });
  const cubeCam = new THREE.CubeCamera(5, 3000, cubeRT); cubeCam.position.copy(P(W / 2, 520, 45)); scene.add(cubeCam);
  M.ball.envMap = cubeRT.texture;
  for (const c of cubeCam.children) c.layers.enable(1);
  // a dark band round the horizon (reflection only): the classic chrome-ball look, so the ball never reads as glass
  { const band = new THREE.Mesh(new THREE.CylinderGeometry(1400, 1400, 260, 48, 1, true), new THREE.MeshBasicMaterial({ color: '#07060c', side: THREE.BackSide }));
    band.position.copy(P(W / 2, 520, 150)); band.layers.set(1); scene.add(band); }
  // reflection-only light panels (layer 1): the cabinet's lamps and backbox the ball would mirror
  const panelMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#f2f4f8').multiplyScalar(2.0), side: THREE.DoubleSide, toneMapped: false });
  for (const [x, y, w, h, z] of [[W / 2, 1250, 520, 160, 420], [-120, 520, 60, 900, 420], [W + 120, 520, 60, 900, 420], [W / 2, -250, 400, 90, 420], [W / 2, 560, 360, 520, 900]]) {
    const pnl = new THREE.Mesh(new THREE.PlaneGeometry(w, h), panelMat); pnl.position.copy(P(x, y, z)); pnl.lookAt(P(W / 2, 520, 0)); pnl.layers.set(1); scene.add(pnl);
  }
  let cubeAge = 1e9, cubes = 0;   // cubes: how often it was drawn, for tests
  // three filters the reflection into a target of its own for the ball's material and never lets that go: it is reached through the material
  function freeCube() { const env = renderer.properties.get(M.ball).envMap; if (env && env.renderTarget) env.renderTarget.dispose(); cubeRT.dispose(); }
  // another tier's reflection: a target of its size, filled at the next frame
  function resizeCube() {
    if (cubeRT.width === cubeSize()) return;
    freeCube();
    cubeRT = new THREE.WebGLCubeRenderTarget(cubeSize(), { type: THREE.HalfFloatType });
    cubeCam.renderTarget = cubeRT; M.ball.envMap = cubeRT.texture; cubeAge = 1e9;
  }
  const moodState = { key: 'none', t0: 0, fromC: new THREE.Color(LIGHTING_SPEC.hemi.sky), fromKC: new THREE.Color(LIGHTING_SPEC.key.color), fromK: LIGHTING_SPEC.key.intensity, fromH: LIGHTING_SPEC.hemi.intensity, settled: true };
  let lastMoodScale = 1;
  const lastFx = (fx, fn) => { for (let i = fx.length - 1; i >= 0; i--) if (fn(fx[i])) return fx[i]; return null; };
  const SIDES = ['L', 'R'];
  const LS = LIGHTING_SPEC, MOOD_MB = LS.mood.mb, MOOD_MODE = LS.mood.mode;
  const swAt = switchCenters(T);
  const tmpPt = { x: CX, y: 600 }, FALLBACK_AT = { x: CX, y: 600 };
  const flashOpts = { kickers, fallback: FALLBACK_AT, tmp: tmpPt };
  const flashAt = (e) => visualOrigin(e, swAt, flashOpts);
  const artList = Object.entries(artPlanes);
  const bigBuf = [], seenSw3d = [], spPts = [];

  // ------------------------------------------------------------------------------------------- balls
  const ballGeo = new THREE.SphereGeometry(BALL_R, 40, 28);
  // W6-S4-01: the balls, their rims and trails are drawn after the name tags (renderOrder 5) and the hit flash (6), which draw over everything
  // (depthTest off), so no plaque ever covers a ball. three.js draws every opaque thing before any transparent one, so the ball's material is
  // marked transparent (at opacity 1 it looks the same, and it still writes depth and casts its shadow) to be drawn in that later list, at BALL_OVER.
  M.ball.transparent = true;
  const shadowMat = new THREE.MeshBasicMaterial({ map: soft, color: '#000000', transparent: true, opacity: BALL_SHADOW.field, depthWrite: false });
  const ballPool = [];
  const shooterExit = T.triggers.find(q => q.name === 'shooterLane');
  // One camera-facing pair below the steel and above the live tags. Keep it
  // out of the cube camera so it never comes back as a false reflection.
  const arcPlate = document.createElement('canvas');
  arcPlate.width = arcPlate.height = 96;
  returnArcs(arcPlate.getContext('2d'), 48, 48, 22);
  const arcMap = new THREE.CanvasTexture(arcPlate); arcMap.colorSpace = THREE.SRGBColorSpace;
  const arcs = new THREE.Sprite(new THREE.SpriteMaterial({ map: arcMap, depthTest: false, depthWrite: false, toneMapped: false }));
  arcs.scale.setScalar(BALL_R * 96 / 22);
  arcs.renderOrder = BALL_OVER - 0.5; arcs.visible = false; scene.add(arcs);
  // the rim glow: a soft ring a little outside the ball's edge; the trail: ghost discs of the same soft light
  const rimTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.4, 'rgba(255,255,255,0)'); gr.addColorStop(0.62, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.8, 'rgba(255,255,255,0.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
  const rimMat = new THREE.MeshBasicMaterial({ map: rimTex, color: HIGHLIGHT.rimSingle, transparent: true, opacity: HIGHLIGHT.rim, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const rimGeo = new THREE.PlaneGeometry(BALL_R * 4, BALL_R * 4); rimGeo.rotateX(-Math.PI / 2);
  const ghostGeo = new THREE.PlaneGeometry(BALL_R * 2.3, BALL_R * 2.3); ghostGeo.rotateX(-Math.PI / 2);
  const TRAIL_RING = HIGHLIGHT.trailGhosts + 1;
  const getBall = (i) => {
    while (ballPool.length <= i) {
      const m = new THREE.Mesh(ballGeo, M.ball); m.castShadow = true; m.renderOrder = BALL_OVER;
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(BALL_R * BALL_SHADOW.size, BALL_R * BALL_SHADOW.size), shadowMat.clone()); sh.rotation.x = -Math.PI / 2; sh.renderOrder = 1;
      const rim = new THREE.Mesh(rimGeo, rimMat.clone()); rim.renderOrder = BALL_OVER + 0.5; rim.visible = false;
      const ghosts = Array.from({ length: HIGHLIGHT.trailGhosts }, () => { const g = new THREE.Mesh(ghostGeo, new THREE.MeshBasicMaterial({ map: soft, color: '#dfe8ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); g.renderOrder = BALL_OVER + 0.5; g.visible = false; return g; });
      scene.add(m, sh, rim, ...ghosts); ballPool.push({ m, sh, rim, ghosts, trail: new Float32Array(TRAIL_RING * 3), trailHead: 0, trailLen: 0, lastId: -1, z: 0, wasHeld: false, heldAt: -10, heldFromX: 0, heldFromY: 0, popAt: -10, lastX: 0, lastY: 0, lastLayer: LAYER.FIELD, lastZ: 0, landAt: -10, landH: 0 });
    }
    return ballPool[i];
  };

  // ------------------------------------------------------------------------------------------- steam
  const steamMax = Math.max(...Object.values(TIERS).map((q) => q.steam)), steamRnd = mulberry32(0x143);   // room for the most any tier shows; how many it does show is the tier's own (Q.steam)
  const sGeo = new THREE.BufferGeometry();
  const sPos = new Float32Array(steamMax * 3), sCol = new Float32Array(steamMax * 3), sLife = new Float32Array(steamMax), sSrc = new Uint8Array(steamMax);
  sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  sGeo.setAttribute('color', new THREE.BufferAttribute(sCol, 3));
  const steam = new THREE.Points(sGeo, new THREE.PointsMaterial({ map: soft, size: 95, transparent: true, opacity: 0.06, depthWrite: false, blending: THREE.AdditiveBlending, color: '#dff6ff', vertexColors: true, sizeAttenuation: true }));
  steam.renderOrder = 3; scene.add(steam);
  const steamSources = bumpers.map((c) => [c.x, c.y]).concat([[300, 930], [250, 960]]);
  const steamFade = (a) => { const fi = a < 0.16 ? a / 0.16 : 1, fo = a > 0.65 ? Math.max(0, 1 - (a - 0.65) / 0.35) : 1; return fi * fo; };
  let steamCursor = 0, steamPuffs = 0;
  for (let i = 0; i < steamMax; i++) { sLife[i] = steamRnd(); sSrc[i] = i % steamSources.length; }
  const steamAt = (i, t) => {
    const src = steamSources[sSrc[i]], a = sLife[i], seed = i * 12.9898;
    const x = src[0] + Math.sin(seed + t * 0.7) * 10 * a + (Math.sin(seed) * 8), y = src[1] + a * 30 + Math.cos(seed) * 8;
    sPos[i * 3] = x - ox; sPos[i * 3 + 1] = 25 + a * 55; sPos[i * 3 + 2] = oz - y;
    const f = steamFade(a);
    sCol[i * 3] = f; sCol[i * 3 + 1] = f; sCol[i * 3 + 2] = f;
  };
  // reduced motion (W6-S5-01): a still veil, laid out once and not touched again; any run of particles from the first is spread evenly over the springs and their height
  let veil = false;
  const layVeil = () => { veil = true; for (let i = 0; i < steamMax; i++) { const n = steamSources.length; sSrc[i] = i % n; sLife[i] = (Math.floor(i / n) * 0.618034 + sSrc[i] / n) % 1; steamAt(i, 0); } sGeo.attributes.position.needsUpdate = true; sGeo.attributes.color.needsUpdate = true; };

  // ------------------------------------------------------------------------------------------- pooled hit sparks (W4-S3-02)
  // Single draw call, <= 48 active sparks, pre-allocated typed arrays, seeded mulberry32 RNG, off under reduced motion.
  const sparkRnd = mulberry32(0x59a2);
  const spGeo = new THREE.BufferGeometry();
  const spPos = new Float32Array(SPARK_MAX * 3), spCol = new Float32Array(SPARK_MAX * 3);
  const spX0 = new Float32Array(SPARK_MAX), spY0 = new Float32Array(SPARK_MAX), spZ0 = new Float32Array(SPARK_MAX);
  const spVx = new Float32Array(SPARK_MAX), spVy = new Float32Array(SPARK_MAX), spVz = new Float32Array(SPARK_MAX);
  const spAge = new Float32Array(SPARK_MAX), spDur = new Float32Array(SPARK_MAX);
  const spR = new Float32Array(SPARK_MAX), spG = new Float32Array(SPARK_MAX), spB = new Float32Array(SPARK_MAX);
  const spAlive = new Uint8Array(SPARK_MAX);
  spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
  spGeo.setAttribute('color', new THREE.BufferAttribute(spCol, 3));
  spGeo.setDrawRange(0, 0);
  const sparks = new THREE.Points(spGeo, new THREE.PointsMaterial({ map: soft, size: 16, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true, toneMapped: false, sizeAttenuation: true }));
  sparks.renderOrder = 4; sparks.frustumCulled = false; sparks.visible = false; scene.add(sparks);
  let spCursor = 0, spActive = 0;
  const spawnSparks = (x, y, z, count, speed, dur, hex, hdr, ringR = 0) => {
    tmpC.set(hex);
    const cr = tmpC.r * hdr, cg = tmpC.g * hdr, cb = tmpC.b * hdr;
    for (let k = 0; k < count; k++) {
      const idx = spCursor; spCursor = (spCursor + 1) % SPARK_MAX;
      const ang = sparkRnd() * Math.PI * 2, spd = speed * (0.55 + sparkRnd() * 0.75);
      spX0[idx] = x + Math.cos(ang) * ringR; spY0[idx] = y + Math.sin(ang) * ringR; spZ0[idx] = z;
      spVx[idx] = Math.cos(ang) * spd; spVy[idx] = Math.sin(ang) * spd; spVz[idx] = 65 + sparkRnd() * 115;
      spAge[idx] = 0; spDur[idx] = dur * (0.78 + sparkRnd() * 0.44);
      spR[idx] = cr; spG[idx] = cg; spB[idx] = cb;
      spAlive[idx] = 1;
    }
  };

  // ------------------------------------------------------------------------------------------- W1-S5-03: exterior glass corners (1 draw) & localized rail spill (<=1 draw)
  const gMesh = (() => {
    const pos = [], col = [], idx = [];
    for (const [z, w, , , c4, segs] of glassCornerLayers()) for (const [[ax, ay], [bx, by]] of segs) {
      const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1, nx = -dy / L * w / 2, ny = dx / L * w / 2, v0 = pos.length / 3;
      for (const [x, y] of [[ax - nx, ay - ny], [ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny]]) { const pt = P(x, y, z); pos.push(pt.x, pt.y, pt.z); col.push(...c4); }
      idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 4));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#fff', vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
    m.renderOrder = 8; m.frustumCulled = false; scene.add(m);
    return m;
  })();
  const nr3 = makeNearRails(T, 2), spMesh = new THREE.InstancedMesh(haloGeo, new THREE.MeshBasicMaterial({ map: soft, color: '#fff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 6);
  spMesh.setColorAt(0, tmpC.setRGB(0, 0, 0)); spMesh.count = 0; spMesh.renderOrder = 3; spMesh.frustumCulled = false; spMesh.visible = false; scene.add(spMesh);
  let spN = 0;

  // ------------------------------------------------------------------------------------------- lights
  const hemi = new THREE.HemisphereLight(LS.hemi.sky, LS.hemi.ground, LS.hemi.intensity); scene.add(hemi);
  // key light from the player's side, high: its mirror reflection points away from the near-overhead camera
  const key = new THREE.DirectionalLight(LS.key.color, LS.key.intensity);
  key.position.copy(P(CX - 140, -700, 1500)); key.target.position.copy(P(CX, 520, 0));
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight(LS.rim.color, LS.rim.intensity); rim.position.set(-400, 600, -800); scene.add(rim);
  // point lights cost every lit pixel, so the tier decides how many exist (GI pairs top to bottom, flashers for events)
  const FL = LS.flasher, GI = LS.gi;
  const flasherPool = [0, 1].map(() => new THREE.PointLight(FL.color, 0, FL.distance, FL.decay));
  const giPool = GI.at.map(([x, y]) => { const l = new THREE.PointLight(GI.color, GI.intensity, GI.distance, GI.decay); l.position.copy(P(x, y, GI.h)); return l; });
  const hemiBase = () => (tierName === 'low' ? LS.hemi.low : LS.hemi.intensity);   // Low has no room reflection: a stronger fill instead
  let flashers = [], giLights = [];
  // the glow that stands in for a flasher on the medium tier: a soft additive disc
  const glowSprite = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32); rg.addColorStop(0, 'rgba(255,214,150,1)'); rg.addColorStop(0.35, 'rgba(255,160,80,0.55)'); rg.addColorStop(1, 'rgba(255,140,60,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
    const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, toneMapped: false }));
    s.renderOrder = 5; s.visible = false; scene.add(s); return s;
  })();
  function applyLights() {
    for (const l of [...flasherPool, ...giPool]) scene.remove(l);
    flashers = flasherPool.slice(0, Q.flashers); flashers.forEach((l) => scene.add(l));
    const g = giPool.slice(0, Q.gi); g.forEach((l) => { l.intensity = l.userData.base = GI.intensity * (GI.at.length / Math.max(2, Q.gi)) * GI.share; scene.add(l); }); giLights = g;
    // Low drops the environment map (its per-pixel sampling dominates software GL) and lifts the fill instead
    scene.environment = tierName === 'low' ? null : envRT.texture;
    scene.environmentIntensity = LS.env;
    hemi.intensity = hemiBase();
    pfTex.anisotropy = tierName === 'low' ? 2 : renderer.capabilities.getMaxAnisotropy(); pfTex.needsUpdate = true;
  }
  applyLights();

  // ------------------------------------------------------------------------------------------- camera
  const camera = new THREE.PerspectiveCamera(FOV, 1, 10, 6000);
  // pitch off vertical: near-overhead, a little more on a canvas wider than it needs (camera.js)
  let PITCH = 0.32;
  let camMode = 'full', shake = 0, shakeDir = 0, projRev = 0, fontRev = 0;
  function fitCamera(aspect) {
    camera.aspect = aspect; camera.updateProjectionMatrix();
    PITCH = pitchFor(aspect);
    const target = P(W / 2, H * AIM, 0), c = cameraFor(aspect, W, H);   // the whole table, always
    camera.position.copy(P(c.x, c.y, c.z));
    camera.lookAt(target);
    camera.userData.base = camera.position.clone();
    placePullScale();
    projRev++;
  }
  // slide the plunger's scale to where this camera sees the tip's edge (14 mm above the floor) over the floor, so the letters read true from any of them
  function placePullScale() {
    const p = T.plunger, at = P((PULL_SCALE.x0 + PULL_SCALE.x1) / 2, p.y - p.maxPull / 2, 0), c = camera.position;
    pullMesh.position.set(at.x, 0.24, at.z + (at.z - c.z) * 14 / Math.max(1, c.y - 14));
  }

  // CSS pixels per table mm at a point, for a canvas w CSS pixels wide (the camera must be placed)
  function cssPerMm(x, y, w) { camera.updateMatrixWorld(); const a = P(x, y, 0, tmpA).project(camera), b = P(x + 20, y, 0, tmpB).project(camera); return Math.hypot((b.x - a.x) * w / 2, (b.y - a.y) * (w / camera.aspect) / 2) / 20; }
  // paint the lettering at the size this screen needs; nothing is repainted when no label's size changed
  function layoutLabels(w) {
    const px = Q.lbl;
    const scales = labelList.map((l) => Math.round(labelScale(cssPerMm(l.x, l.y, w), l.size, l.cap) * 20) / 20);
    const key = px + ':' + scales.join();
    if (key === lblKey) return;
    const t0 = performance.now();
    lblKey = key; lblScales = scales;
    const byLabel = new Map(labelList.map((l, i) => [l, scales[i]]));
    setPicture(lblTex, paintLabels(T, lamps, px, (l) => byLabel.get(l) || 1, labelList)); lblMesh.visible = true;
    const dt = performance.now() - t0; perf3d.labelsMs = dt; perf3d.labelsCount++; if (dt > perf3d.labelsMaxMs) perf3d.labelsMaxMs = dt;
  }

  // the bathhouse name flash: one sprite, its picture swapped for the house that was hit
  const nameTex = {};
  const nameFont = `700 84px ${DISPLAY}`;
  decals.font.used.name = nameFont;
  // the plaque: a dark ground, a gold rule and the name in cream, as wide as the name and `pad` px (at the 84 px type) each side of it, `ht` px tall
  // (the flash's 128; the tags' NAME_TAG.k type sizes, W6-S4-01)
  const plaque = (name, pad, ht = 128, st = null) => {
    const c = document.createElement('canvas'), g = c.getContext('2d'); g.font = nameFont;
    c.width = Math.ceil(g.measureText(name).width) + 2 * pad + 12; c.height = ht;   // as wide as the name (W2-S4-05)
    g.fillStyle = st ? st.fill : 'rgba(10,8,18,0.86)'; g.beginPath(); g.roundRect ? g.roundRect(6, 6, c.width - 12, ht - 12, (26 * ht) / 128) : g.rect(6, 6, c.width - 12, ht - 12); g.fill();
    g.lineWidth = st ? st.line : 6; g.strokeStyle = st ? st.border : '#d4af37'; g.stroke();
    g.fillStyle = st ? st.text : '#fff3cf'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = nameFont;
    g.fillText(name, c.width / 2, ht / 2 + 4);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.userData.aspect = c.width / c.height; return t;
  };
  const nameTexture = (name) => nameTex[name] || (nameTex[name] = plaque(name, NAME_FLASH.pad));
  const nameSprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false }));
  nameSprite.renderOrder = 6; nameSprite.visible = false; scene.add(nameSprite);
  let nameShown = '', nameHouse = -1, nameFlashStrip = null;   // the name showing, its house (-1 for none), or strip descriptor when <LABEL_MIN_PX
  function nameFlash(fx, t, reduced, w) {
    const e = lastFx(fx, (q) => q.k === 'flash' && /^bh/.test(q.name || '') && t - q.t >= 0 && t - q.t < NAME_FLASH.inS + NAME_FLASH.holdS + NAME_FLASH.outS);
    nameHouse = -1; nameFlashStrip = null;
    if (!e) { nameSprite.visible = false; nameShown = ''; return; }
    const age = t - e.t, N = NAME_FLASH, a = nameFlashAlpha(age);   // W4-S1-03: eased in, held, eased out (it ramped at a constant rate)
    const tg = targets.find((q) => q.name === e.name), house = e.name.slice(2).toUpperCase(), hi = BATHHOUSES.findIndex((b) => b.toUpperCase() === house);
    if (!tg || hi < 0) { nameSprite.visible = false; return; }
    const sg = T.segs[tg.seg], mx = (sg.ax + sg.bx) / 2, my = (sg.ay + sg.by) / 2;
    if (house !== nameShown) { nameShown = house; nameSprite.material.map = nameTexture(house); nameSprite.material.needsUpdate = true; }
    const hmm = Math.max(34, N.px / Math.max(0.2, cssPerMm(mx, my, w)) / 0.55), hw = hmm * nameSprite.material.map.userData.aspect / 2;   // tall enough that the type is N.px CSS pixels high
    const at = nameFlashAt(hi, hw * 2, LABEL_MIN_PX / N.px, hmm);   // W6-S4-01 / W3-S5-01: fit to band or route to passive strip if <LABEL_MIN_PX
    const op = Math.max(0, Math.min(1, a));
    nameHouse = hi;
    if (at.dock === 'strip') {
      nameSprite.visible = false;
      nameFlashStrip = { house: hi, name: house, side: hi < 4 ? 0 : 1, opacity: op };
      return;
    }
    nameSprite.scale.set(hw * 2 * at.s, hmm * at.s, 1);
    P(at.x, at.y, N.lift + nameFlashRise(age, reduced), nameSprite.position);
    nameSprite.material.opacity = op; nameSprite.visible = true;
  }

  // W6-S4-03 / W2-S5-01 / W3-S5-01: live houses' name tags (active modes) and quiet open-play hint tags (final 1-2 missing houses) share
  // labels.js NAME_TAG and nameTagLayout, keying cache on mask, hint, width, height, projection and loaded font revision.
  const tagTex = {}, hintTagTex = {}, tagSprites = [];
  const tagState = { mask: 0, liveMask: 0, hintMask: 0, hint: false, w: 0, h: 0, projRev: -1, fontRev: -1, layouts: 0, list: [] };
  const TAG_K = NAME_TAG.k;   // a tag plaque's height in its type sizes (the texture's round(84 k) px over its 84 px type)
  const tagTexture = (name, isHint = false) => isHint
    ? (hintTagTex[name] || (hintTagTex[name] = plaque(name, Math.round(NAME_TAG.pad * 84), Math.round(TAG_K * 84), ROW_HINT_TAG)))
    : (tagTex[name] || (tagTex[name] = plaque(name, Math.round(NAME_TAG.pad * 84), Math.round(TAG_K * 84))));
  const bumpFontRev = () => {
    fontRev++;
    for (const bag of [nameTex, tagTex, hintTagTex]) {
      for (const k of Object.keys(bag)) { bag[k].dispose(); delete bag[k]; }
    }
    nameShown = ''; tagState.mask = -1;
  };
  if (typeof document !== 'undefined' && document.fonts) {
    if (document.fonts.ready) document.fonts.ready.then(() => { if (!fontsReady) { fontsReady = true; bumpFontRev(); } }, () => {});
    if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', bumpFontRev);
  }
  function nameTags(G, demo, w, h) {
    const liveMask = demo ? 0 : rowLiveMask(G);
    const hintMask = demo || liveMask ? 0 : rowOpenHintMask(G);
    const mask = liveMask | hintMask, isHint = !liveMask && !!hintMask;
    for (const q of tagState.list) if (tagSprites[q.i]) tagSprites[q.i].visible = q.dock !== 'strip' && q.i !== nameHouse;   // its own flash stands in for it
    if (mask === tagState.mask && isHint === tagState.hint && w === tagState.w && h === tagState.h && projRev === tagState.projRev && fontRev === tagState.fontRev) return;
    tagState.mask = mask; tagState.liveMask = liveMask; tagState.hintMask = hintMask; tagState.hint = isHint;
    tagState.w = w; tagState.h = h; tagState.projRev = projRev; tagState.fontRev = fontRev; tagState.layouts++;
    for (const sp of tagSprites) if (sp) sp.visible = false;
    tagState.list = mask ? nameTagLayout(mask, (i, y) => {
      const th = (NAME_TAG.px * TAG_K) / Math.max(0.2, cssPerMm(i < 4 ? CX - 80 : CX + 80, y, w));   // type NAME_TAG.px CSS pixels tall
      return [th * tagTexture(BATHHOUSES[i].toUpperCase(), isHint).userData.aspect, th];
    }, { pitch: PITCH }) : [];
    for (const q of tagState.list) {
      if (q.dock === 'strip') continue;
      const tex = tagTexture(BATHHOUSES[q.i].toUpperCase(), isHint);
      let sp = tagSprites[q.i];
      if (!sp) { sp = tagSprites[q.i] = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false })); sp.renderOrder = 5; scene.add(sp); }
      else if (sp.material.map !== tex) { sp.material.map = tex; sp.material.needsUpdate = true; }
      sp.scale.set(q.w, q.h, 1); P(q.x, q.y, NAME_TAG.lift, sp.position); sp.visible = q.i !== nameHouse;
    }
  }

  // ------------------------------------------------------------------------------------------- post
  let composer = null, bloom = null, rtW = 1, rtH = 1, postTier = '', posts = 0;   // posts: how often the chain was built, for tests
  const tmpV2 = new THREE.Vector2();
  // the composer frees its own two targets and nothing of its passes: the bloom pass alone holds eleven more and seven materials (W3-P-N01, W3-S5-02)
  function freePost() {
    if (!composer) return;
    for (const p of composer.passes) p.dispose();
    composer.dispose(); composer = bloom = null;
  }
  function freeShadow() { const m = key.shadow.map; if (!m) return; if (m.depthTexture) { m.depthTexture.dispose(); m.depthTexture = null; } m.dispose(); key.shadow.map = null; }
  function sizeBloom() {
    if (!bloom) return;
    const bw = Math.max(1, Math.round(rtW * Q.bloom)), bh = Math.max(1, Math.round(rtH * Q.bloom));
    bloom.resolution.set(bw, bh);
    bloom.setSize(bw, bh);
  }
  function wrapPass(pass, keyName, countTris = false) {
    const orig = pass.render.bind(pass);
    pass.render = function (r, wb, rb, dt, mask) {
      const c0 = r.info.render.calls, t0 = r.info.render.triangles;
      orig(r, wb, rb, dt, mask);
      passCalls[keyName] = r.info.render.calls - c0;
      if (countTris) passCalls.mainTris = r.info.render.triangles - t0;
    };
    return pass;
  }
  function buildPost() {
    const t0 = performance.now();
    if (key.shadow.map && key.shadow.map.width !== Q.shadow) freeShadow();   // the map keeps its first size until it is let go; Low has none
    renderer.shadowMap.enabled = Q.shadow > 0;
    key.castShadow = Q.shadow > 0;
    if (Q.shadow) {
      key.shadow.mapSize.set(Q.shadow, Q.shadow); key.shadow.bias = -0.0005; key.shadow.normalBias = 0.8; key.shadow.radius = 3;
      const sc = key.shadow.camera; sc.left = -420; sc.right = 420; sc.top = 720; sc.bottom = -720; sc.near = 600; sc.far = 3400; sc.updateProjectionMatrix();
    }
    if (postTier === tierName) {
      if (composer) {
        if (composer._pixelRatio !== 1) composer.setPixelRatio(1);
        composer.setSize(rtW, rtH);
        sizeBloom();
      }
      const dt = performance.now() - t0; perf3d.postMs = dt; if (dt > perf3d.postMaxMs) perf3d.postMaxMs = dt;
      return;
    }   // a new size only: its targets are resized on the single integer drawing-buffer basis, its shaders stay
    freePost(); posts++; postTier = tierName;
    if (!Q.bloom) {
      const dt = performance.now() - t0; perf3d.postMs = dt; if (dt > perf3d.postMaxMs) perf3d.postMaxMs = dt;
      return;
    }
    const rt = new THREE.WebGLRenderTarget(rtW, rtH, { type: THREE.HalfFloatType, samples: Q.msaa });
    composer = new THREE.EffectComposer(renderer, rt);
    composer.setPixelRatio(1);   // W3-P-N01: rtW/rtH are already physical drawing-buffer pixels; never multiply by DPR a second time
    composer.addPass(wrapPass(new THREE.RenderPass(scene, camera), 'main', true));
    const bw = Math.max(1, Math.round(rtW * Q.bloom)), bh = Math.max(1, Math.round(rtH * Q.bloom));
    bloom = wrapPass(new THREE.UnrealBloomPass(new THREE.Vector2(bw, bh), BLOOM.strength, BLOOM.radius, BLOOM.threshold), 'bloom');
    composer.addPass(bloom);
    composer.addPass(wrapPass(new THREE.OutputPass(), 'output'));
    composer.setSize(rtW, rtH);
    sizeBloom();
    const dt = performance.now() - t0; perf3d.postMs = dt; if (dt > perf3d.postMaxMs) perf3d.postMaxMs = dt;
  }

  // ------------------------------------------------------------------------------------------- runtime
  let lastT = 0;
  // the tower as it stands: its level, how tall it is (mm), the scales of it and its parts, how far its sections and deck are down, and the beacon's light
  // W3-S2-03: the contact shadows as drawn (W3-S2-01: the balls' too, with the height each rides): each spot's darkness, whether the program that draws them takes it (its shader reads vDark), and each
  // flipper's spot: where its middle lies (table mm), which way it points (radians, as a flipper's angle) and how dark it is
  function shadowInfo() {
    scene.updateMatrixWorld();
    const prog = renderer.properties.get(contact.sm.material).currentProgram, gl = renderer.getContext();
    const v = new THREE.Vector3(), d = new THREE.Vector3();
    return { balls: ballPool.filter((B) => B.sh.visible).map((B) => ({ z: +B.z.toFixed(2), y: +B.sh.position.y.toFixed(3), opacity: +B.sh.material.opacity.toFixed(4), dx: +(B.sh.position.x - B.m.position.x).toFixed(2), dz: +(B.sh.position.z - B.m.position.z).toFixed(2), size: +(B.sh.geometry.parameters.width).toFixed(2) })), dark: Array.from(contact.dark.array), opacity: contact.sm.material.opacity, shader: (() => { try { return prog ? /vDark/.test(gl.getShaderSource(prog.fragmentShader)) : null; } catch { return null; } })(),
      flippers: flipShadows.map((m) => { m.getWorldPosition(v); d.set(1, 0, 0).transformDirection(m.matrixWorld); return { at: [+(v.x + ox).toFixed(2), +(oz - v.z).toFixed(2), +v.y.toFixed(2)], angle: +Math.atan2(-d.z, d.x).toFixed(4), opacity: m.material.opacity }; }) };
  }
  function towerInfo() { scene.updateMatrixWorld(); return { level: +prog.tower.toFixed(3), height: +new THREE.Box3().setFromObject(tw).max.y.toFixed(1), low: +new THREE.Box3().setFromObject(tw).min.y.toFixed(2), scales: [tw, ...twParts].map((o) => o.scale.toArray()), down: twParts.map((o, k) => +((twAt[k] - o.position.y) * 1000).toFixed(2)), beacon: beaconMats.map((m) => m.emissiveIntensity), crown: towerHalo ? +towerHalo.material.opacity.toFixed(3) : 0 }; }
  function setSlingFlex(sb, flex) {
    if (Math.abs(flex - sb.lastFlex) <= 1e-4) return;
    sb.lastFlex = flex;
    const arr = sb.posAttr.array, base = sb.basePos, w = sb.weights, nx = sb.n[0], ny = sb.n[1];
    let endMax = 0;
    for (let vi = 0; vi < w.length; vi++) {
      const f = flex * w[vi], vi3 = vi * 3;
      arr[vi3] = base[vi3] + nx * f;
      arr[vi3 + 2] = base[vi3 + 2] - ny * f;
      if (w[vi] === 0) {
        const d = Math.hypot(arr[vi3] - base[vi3], arr[vi3 + 2] - base[vi3 + 2]);
        if (d > endMax) endMax = d;
      }
    }
    sb.endDrift = endMax;
    sb.posAttr.needsUpdate = true;
  }
  let disposed = false;
  const view = {
    kind: '3d',
    houses: houses.length,
    get tier() { return tierName; },
    materialInfo() { return { view: '3d', tier: tierName, glass: GLASS_CORNERS, cubeSize: cubeRT.width, cubes, extraDraws: (gMesh.visible ? 1 : 0) + (spMesh.visible ? 1 : 0), spillActive: spN, spills: spPts.slice() }; },
    /** What a test can read of the picture's cost and the flash: point lights in the scene, the glow sprite that stands in for a flasher, and how metal the metals are. */
    info: () => ({ tier: tierName, metal: { count: metals.length, most: Math.max(0, ...metals.map((e) => e.m.metalness)), coats: coats.length, coat: Math.max(0, ...coats.map((e) => e.m.clearcoat)) }, pointLights: scene.children.filter((o) => o.isPointLight).length, glow: glowSprite.visible ? glowSprite.material.opacity : 0, ripple: ripple.map((r) => ({ visible: r.mesh.visible, x: r.tex.offset.x, y: r.tex.offset.y, color: '#' + r.mesh.material.color.getHexString() })), bloom: bloom ? { strength: bloom.strength, radius: bloom.radius, threshold: bloom.threshold } : null, drawBuf: [canvas.width, canvas.height], post: composer ? { ratio: composer._pixelRatio, draw: [canvas.width, canvas.height], rt1: [composer.renderTarget1.width, composer.renderTarget1.height], rt2: [composer.renderTarget2.width, composer.renderTarget2.height], samples: composer.renderTarget1.samples, bloomScale: Q.bloom, bloom: bloom ? { res: [bloom.resolution.x, bloom.resolution.y], bright: [bloom.renderTargetBright.width, bloom.renderTargetBright.height], mips: bloom.renderTargetsHorizontal.map((t) => [t.width, t.height]) } : null } : null, passCalls: { ...passCalls }, slings: ['L', 'R'].map((s) => +slings[s].material.emissiveIntensity.toFixed(3)), steam: { opacity: steam.material.opacity, shown: sGeo.drawRange.count }, buffers: { pf: pfTex.image.width, label: lblTex.image.width, cube: cubeRT.width, shadow: key.shadow.map ? key.shadow.map.width : 0, steam: sPos.length / 3 }, posts, cubes, toys: { parts: toys.parts, mats: toys.mats.size, models: toys.names.size }, memory: { ...renderer.info.memory }, shadows: shadowInfo() }),
    perfInfo(reset = false) {
      const snap = {
        resizeMs: +perf3d.resizeMs.toFixed(3), resizeMaxMs: +perf3d.resizeMaxMs.toFixed(3), resizeCount: perf3d.resizeCount,
        repaintPfMs: +perf3d.repaintPfMs.toFixed(3), repaintPfMaxMs: +perf3d.repaintPfMaxMs.toFixed(3), repaintPfCount: perf3d.repaintPfCount,
        labelsMs: +perf3d.labelsMs.toFixed(3), labelsMaxMs: +perf3d.labelsMaxMs.toFixed(3), labelsCount: perf3d.labelsCount,
        postMs: +perf3d.postMs.toFixed(3), postMaxMs: +perf3d.postMaxMs.toFixed(3), posts,
        drawMs: +perf3d.drawMs.toFixed(3), drawMaxMs: +perf3d.drawMaxMs.toFixed(3),
        drawBuf: [canvas.width, canvas.height],
        passCalls: { ...passCalls },
      };
      if (reset) { perf3d.resizeMaxMs = perf3d.repaintPfMaxMs = perf3d.labelsMaxMs = perf3d.postMaxMs = perf3d.drawMaxMs = 0; }
      return snap;
    },
    maxRatio: () => Q.ratio,
    busy: () => false,
    resize(w, h, ratio) {
      const t0 = performance.now();
      renderer.setPixelRatio(Math.min(ratio, Q.ratio));
      renderer.setSize(w, h, false); renderer.setRenderTarget(null);   // three rounds a fractional size up for its viewport until a target is set, and down after: a pixel's difference
      canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
      renderer.getDrawingBufferSize(tmpV2);
      rtW = Math.max(1, Math.round(tmpV2.x)); rtH = Math.max(1, Math.round(tmpV2.y));
      fitCamera(w / Math.max(1, h));
      if (camMode !== 'full') this.setCamera(camMode);
      layoutLabels(w);
      syncCapScale(w, h);
      buildPost();
      const dt = performance.now() - t0; perf3d.resizeMs = dt; perf3d.resizeCount++; if (dt > perf3d.resizeMaxMs) perf3d.resizeMaxMs = dt;
    },
    /** Change the quality tier; true if it changed (and the view was sized again, with its buffers). */
    setTier(name, governed = false) {
      if (name === 'auto') name = autoTier();
      if (!TIERS[name] || name === tierName) return false;
      tierName = name; Q = TIERS[name];
      if (!governed) gov.settle();   // W6-S6-01: the governor's own step keeps what it knows (the tier it climbed to, so a fall from it gives it up)
      applyLights(); applyMaterials(); resizeCube();
      window.dispatchEvent(new Event('resize'));
      return true;
    },
    /** For tests (W6-S6-01): frames [interval ms, work ms] fed to the governor as draw feeds it, with what it did; then what it knows. */
    governorFeed(list = []) { const acts = list.map(([ms, work]) => govern(ms / 1000, work)).filter(Boolean); return { acts, tier: tierName, ...gov.info() }; },
    hide() { canvas.style.visibility = 'hidden'; },
    clearSparks() {
      spAlive.fill(0); spActive = 0; spGeo.setDrawRange(0, 0); sparks.visible = false;
    },
    /** Free everything this view holds on the GPU (W3-P-N01). The canvas keeps its context, so a new view can be made on it; this one is not drawn again. */
    dispose() {
      if (disposed) return;
      disposed = true;
      if (typeof document !== 'undefined' && document.fonts && document.fonts.removeEventListener) document.fonts.removeEventListener('loadingdone', bumpFontRev);
      freeCube();   // while the ball's material still knows its reflection
      const geos = new Set(), mats = new Set([...Object.values(M), pfMat, pfLow]), texs = new Set([...Object.values(nameTex), ...Object.values(tagTex), ...Object.values(hintTagTex), ...Object.values(decals).flatMap((d) => (d.isTexture ? d : Object.values(d))).filter((x) => x && x.isTexture)]);   // (decals also holds its painters and the font hook)
      scene.traverse((o) => {
        if (o.geometry) geos.add(o.geometry);
        for (const m of [].concat(o.material || [])) mats.add(m);
        if (o.isInstancedMesh) o.dispose();
      });
      for (const m of mats) { for (const v of Object.values(m)) if (v && v.isTexture) texs.add(v); m.dispose(); }
      for (const g of geos) g.dispose();
      for (const x of texs) x.dispose();
      freePost();
      freeShadow(); envRT.dispose();
      renderer.dispose();
    },
    /** Compile the shaders before the first frame, off the main thread where the browser can, so the swap from the first view does not stall. */
    async warm() {
      // Draw the table once into the hidden canvas, a few parts at a time with the page getting a turn in between: the first draw of each
      // part (shader variants for the screen, the bloom pass and the ball's reflection pass, texture uploads) is the slow one.
      const parts = scene.children.filter((o) => !o.isLight), was = parts.map((o) => o.visible), per = Math.max(1, Math.ceil(parts.length / 8));
      try {
        if (shouldAbort && shouldAbort()) return false;
        const seen = new Set();
        scene.traverse((o) => { for (const m of o.material ? [].concat(o.material) : []) for (const k of Object.keys(m)) { const v = m[k]; if (v && v.isTexture && !seen.has(v)) { seen.add(v); renderer.initTexture(v); } } });
        // the reflection pass and the bloom pass render to a target (their own shader variants); the screen's variants only matter without bloom
        renderer.setRenderTarget(cubeRT); await renderer.compileAsync(scene, camera); renderer.setRenderTarget(null);
        if (shouldAbort && shouldAbort()) return false;
        if (!composer) await renderer.compileAsync(scene, camera);
        if (shouldAbort && shouldAbort()) return false;
        for (let i = 0; i < parts.length; i += per) {
          if (shouldAbort && shouldAbort()) return false;
          parts.forEach((o, k) => { o.visible = k >= i && k < i + per ? was[k] : false; });
          cubeCam.update(renderer, scene);
          if (composer) composer.render(); else renderer.render(scene, camera);
          progress(0.9 + 0.1 * Math.min(1, (i + per) / parts.length));
          await yieldUI();
          if (shouldAbort && shouldAbort()) return false;
          if (gate) await gate();
          if (shouldAbort && shouldAbort()) return false;
        }
        return true;
      } catch { return !(shouldAbort && shouldAbort()); } finally { parts.forEach((o, k) => { o.visible = was[k]; }); renderer.setRenderTarget(null); }
    },
    /** For tests: where a table point (mm) lands on the canvas, in CSS pixels, and what the ball highlight is showing. */
    toScreen(x, y, h = 0) { const v = P(x, y, h).project(camera), r = canvas.getBoundingClientRect(); return [(v.x + 1) / 2 * r.width, (1 - v.y) / 2 * r.height]; },
    /** For tests: the lettering's current scale factors, label by label, and its CSS size on this screen. */
    labelInfo() { return labelList.map((l, i) => ({ text: l.text, size: l.size, scale: lblScales[i] || 1, px: l.size * (lblScales[i] || 1) * cssPerMm(l.x, l.y, canvas.getBoundingClientRect().width) })); },
    /** For tests: how much of each mode painting shows (art: its fade, 0 to 1; opacity: as drawn), its ring and its tint, the tower's height factor and the Arlington's window glow. */
    modeInfo() { return { art: Object.fromEntries(Object.entries(artPlanes).map(([id, e]) => [id, +e.a.toFixed(3)])), opacity: Object.fromEntries(Object.entries(artPlanes).map(([id, e]) => [id, +e.plane.material.opacity.toFixed(3)])), ring: artRing.visible ? +artRing.material.opacity.toFixed(3) : 0, tint: +artTint.value.toFixed(3), tower: tw ? towerInfo() : null, arlington: { glow: +prog.arl.toFixed(3), windows: arlGlass.length, scale: ar ? [ar.scale.x, ar.scale.y, ar.scale.z] : null } }; },
    /** For tests (W2-P-N03): each mode painting's canvas as drawn: the source square it took, the colour at its left and right (x 40 and 216
     *  of 256, inside the medallion) and the mean colour of its middle 16 px square, beside the same square of the picture itself. */
    /** For tests (W2-S3-13): the playfield painting at (x, y) table mm, the mean colour of 3x3 pixels. */
    floorAt(x, y) { const k = pf.k, d = pf.canvas.getContext('2d').getImageData(Math.round(x * k) - 1, Math.round((T.height - y) * k) - 1, 3, 3).data, m = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) m[j] += d[i + j] / 9; return m.map(Math.round); },
    artInfo() {
      const mean = (g, x, y, n) => { const d = g.getImageData(x, y, n, n).data, s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += d[i + k]; return s.map((v) => +(v / (n * n)).toFixed(1)); };
      return Object.fromEntries(Object.entries(artTex).map(([key, tex]) => {
        const g = tex.image.getContext('2d'), img = packs.art[key], c = document.createElement('canvas'); c.width = c.height = 256;
        const sg = c.getContext('2d'); sg.drawImage(img, ...coverCrop(img.naturalWidth || img.width, img.naturalHeight || img.height), 0, 0, 256, 256);
        return [key, { crop: artCrop[key], size: [img.naturalWidth || img.width, img.naturalHeight || img.height], left: mean(g, 38, 126, 4), right: mean(g, 214, 126, 4), mid: mean(g, 120, 120, 16), src: mean(sg, 120, 120, 16) }];
      }));
    },
    /** For tests: where each steam particle is, how often they were sent to the GPU, and the level of every lit window and neon. */
    glowInfo() {
      const at = (l) => l.map((m) => m.emissiveIntensity);
      const row = glowMats.filter((e) => e.m.name && /glass_lit|neon|sign/.test(e.m.name));
      return {
        at: Array.from(sPos, Math.round),
        uploads: sGeo.attributes.position.version,
        windows: { row: row.map((e) => e.m.emissiveIntensity), tower: at(towerGlass), arlington: at(arlGlass) },
        finishes: row.map((e) => ({ name: e.m.name, id: e.m.id, base: e.base, intensity: e.m.emissiveIntensity })),
      };
    },
    /** For tests (W4-S3-04 / W4-S3-02): dirty-checked GPU upload counters, pooled sparks, steam puffs/fade, and bumper ring state. */
    vfxInfo() {
      const freshBySrc = [0, 0, 0];
      for (let i = 0; i < Q.steam; i++) if (sSrc[i] < 3 && sLife[i] < 0.12) freshBySrc[sSrc[i]]++;
      return {
        uploads: {
          lamps: lampMeshes.reduce((a, m) => a + m.instanceColor.version, 0),
          halos: halos.instanceColor.version,
          rims: rimMeshes.reduce((a, m) => a + m.instanceColor.version, 0),
        },
        sparks: { active: spActive, max: SPARK_MAX, visible: sparks.visible },
        peaks: bigBuf.map((e) => { const p = flashAt(e); return [+p.x.toFixed(1), +p.y.toFixed(1), e.k, e.sw || e.name || null]; }),
        steamPuffs,
        steamFresh: freshBySrc,
        steamFadeRange: [+(Math.min(...sCol.subarray(0, Q.steam * 3))).toFixed(3), +(Math.max(...sCol.subarray(0, Q.steam * 3))).toFixed(3)],
        bumperRings: bumperObjs.map((b) => ({ scale: +b.ring.scale.x.toFixed(3), opacity: +b.ring.material.opacity.toFixed(3) })),
        haloScales: haloScaleByName,
        litRim: rimMeshes[0] ? { blending: rimMeshes[0].material.blending === THREE.NormalBlending ? 'normal' : 'additive', vertexColors: !!rimMeshes[0].material.vertexColors, renderOrder: rimMeshes[0].renderOrder, keyline: rimMeshes.every((m) => { const a = m.geometry.attributes.color?.array; return !!a && a.some((v) => v < 0.1) && a.some((v) => v > 0.9); }) } : null,
      };
    },
    /** For tests: each bathhouse's window levels and roof glow, the Arlington's roof (its lanterns and wash), the chase's dots, where the plunger's scale lies, how each house stands on the Row's curb (its scale, lowest and highest point, mm up), and the boxes of the toys' seats and of the toys (W3-S3-02: [x0, y0, x1, y1] table mm, then low and high, mm up) and the seats' triangles. */
    landmarkInfo() { const lv = (mesh, n) => Array.from({ length: n }, (_, i) => { const c = new THREE.Color(); mesh.getColorAt(i, c); return Math.max(c.r, c.g, c.b); }); return { houses: Object.fromEntries(houses.map((h) => [h.lamp, h.glass.map((m) => m.emissiveIntensity)])), roofs: Object.fromEntries(lv(roofs, houses.length).map((v, i) => [houses[i].lamp, v])), lanterns: lv(lanterns, LANDMARKS.lanterns.length), wash: wash.visible ? wash.material.opacity : 0, chase: chase.visible ? lv(chase, CHASE.dots) : null, pullScale: oz - pullMesh.position.z,
      seats: (() => { scene.updateMatrixWorld(); return Object.fromEntries(houses.map((h) => { const b = new THREE.Box3().setFromObject(h.o); return [h.lamp, { scale: h.o.scale.toArray(), low: +b.min.y.toFixed(3), top: +b.max.y.toFixed(2) }]; })); })(), curbs: curbs.map((c) => { const b = new THREE.Box3().setFromObject(c); return [+b.min.y.toFixed(3), +b.max.y.toFixed(3)]; }),
      plinths: (() => { const bx = (o) => { const b = new THREE.Box3().setFromObject(o), r = (v) => +v.toFixed(2); return [r(b.min.x + ox), r(oz - b.max.z), r(b.max.x + ox), r(oz - b.min.z), r(b.min.y), r(b.max.y)]; }; const tris = (o) => (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; return { tower: bx(seats.rock), arlington: bx(seats.terrace), collars: seats.collars.map(bx), tris: [seats.rock, seats.terrace, ...seats.collars].map(tris), toys: { tower: tw ? bx(tw) : null, arlington: ar ? bx(ar) : null, bumpers: bumperObjs.map((b) => bx(b.o)) } }; })() }; },
    /** For tests: how many corner points of the solid meshes (no sprites, instances or light layers) lie inside a box in table mm, [x0, y0, z0] to [x1, y1, z1]. */
    solidPoints(lo, hi) {
      const v = new THREE.Vector3(); let n = 0;
      scene.updateMatrixWorld();
      scene.traverse((o) => {
        if (!o.isMesh || o.isInstancedMesh || o.name === 'flipper-shadow' || !o.visible || ballPool.some((B) => B.m === o || B.sh === o || B.rim === o || B.ghosts.includes(o)) || !o.geometry.attributes.position) return;
        const p = o.geometry.attributes.position;
        for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); const at = [v.x + ox, oz - v.z, v.y]; if (at.every((q, k) => q >= lo[k] && q <= hi[k])) n++; }
      });
      return n;
    },
    /** For tests: how far the lane gate's flap is open (radians), and which parts of the scoop and the saucer there are, which hole wears a picture, how bright the lock's lamps and their light are,, the colours of the wire and the ramp's mouth, where the plunger's parts lie (table y) and how bright the kickers are. */
    hardwareInfo() { const at = (n) => scene.getObjectByName(n); return { flippers: flipperObjs.map((o) => { let map = null; o.traverse((n) => { if (n.isMesh && n.material.name === 'flipper_body') map = n.material.map; }); return { scale: o.scale.toArray(), decal: map === decals.flipper ? 'L' : map && map === decals.flipperR ? 'R' : null, font: decals.font.used.bat, fontLoaded: decals.font.loaded }; }), gate: flap.rotation.x, parts: ['hole-scoop', 'scoop-hood', 'scoop-glow', 'hole-saucer'].filter(at), cups: ['hole-scoop', 'hole-saucer'].map((n) => !!(at(n) && at(n).material.map)), lockLamps: [lockLamps, lockHalos].map((mesh) => { const c = new THREE.Color(); mesh.getColorAt(1, c); return Math.max(c.r, c.g, c.b); }), colors: Object.fromEntries([['wire', M.wireChrome], ['gold', M.gold], ['amber', M.amberLip]].map(([n, m]) => [n, m.color.getHSL({})])),
      plunger: (() => { scene.updateMatrixWorld(); const y = (o) => { const b = new THREE.Box3().setFromObject(o); return [+(oz - b.max.z).toFixed(2), +(oz - b.min.z).toFixed(2)]; }; return { rod: y(plungerRod), spring: y(plungerSpring), tip: y(plungerTip), plate: y(plungerPlate), collar: plungerCollar.parent === scene && plungerCollar.visible ? y(plungerCollar) : null, squeeze: +plungerSpring.scale.y.toFixed(2) }; })(),
      kickers: kickers.map((k) => ({ side: k.side, x: k.x, y: k.y, glow: +k.mat.emissiveIntensity.toFixed(3) })),
      kickSocketZ: (() => { if (!kickSockets) return null; kickSockets.getMatrixAt(0, tmpM); return +tmpM.elements[13].toFixed(3); })(),
      kickStarZ: (() => { const i = lamps.findIndex((l) => l.name === 'kickL'); if (i < 0) return null; lampInst[i].mesh.getMatrixAt(lampInst[i].k, tmpM); return +tmpM.elements[13].toFixed(3); })(),
      kickHaloZ: (() => { const i = lamps.findIndex((l) => l.name === 'kickL'); if (i < 0) return null; halos.getMatrixAt(i, tmpM); return +tmpM.elements[13].toFixed(3); })(),
      kickRimZ: (() => { const i = lamps.findIndex((l) => l.name === 'kickL'); return i < 0 || !rimBase[i] ? null : +rimBase[i].elements[13].toFixed(3); })(),
      kickerH: KICKER.h,
      finish: Object.fromEntries([...toyMats].map(([k, m]) => [k, { color: m.color.getHexString(), opacity: +m.opacity.toFixed(3), transparent: m.transparent, roughness: +m.roughness.toFixed(3), metalness: +m.metalness.toFixed(3), env: +m.envMapIntensity.toFixed(3), emissive: m.emissive ? m.emissive.getHexString() : null, map: !!m.map }])),   // W3-S3-16: each toy's parts as drawn
      fonts: { ready: fontsReady, loaded: decals.font.loaded, used: { ...decals.font.used } },
      cabinet: (() => {
        const map = M.wood.map, img = map && map.image;
        if (!img) return { textured: false };
        const ctx = img.getContext('2d'), d = ctx.getImageData(0, 0, img.width, img.height).data;
        let sum = 0, sum2 = 0, n = d.length / 4, brass = 0;
        for (let i = 0; i < d.length; i += 4) {
          const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          sum += l; sum2 += l * l;
          if (d[i] > 105 && d[i + 1] > 78 && d[i] > d[i + 2] + 32) brass++;
        }
        const mean = sum / n, std = Math.sqrt(Math.max(0, sum2 / n - mean * mean));
        return { textured: true, tiling: map.wrapS === THREE.RepeatWrapping && map.wrapT === THREE.RepeatWrapping, size: [img.width, img.height], mean: +mean.toFixed(1), grainStd: +std.toFixed(2), brassPx: brass };
      })(),
      apron: (() => {
        const ctx = apronTex.image.getContext('2d'), d = ctx.getImageData(688, 32, 292, 80).data;
        let gold = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] > 105 && d[i + 1] > 85 && d[i] > d[i + 2] + 28) gold++;
        const countGold = (x, y, w, h) => {
          const p = ctx.getImageData(x, y, w, h).data; let n = 0;
          for (let i = 0; i < p.length; i += 4) if (p[i] > 115 && p[i + 1] > 90 && p[i] > p[i + 2] + 32) n++;
          return n;
        };
        const borderGoldPx = countGold(36, 18, 348, 9) + countGold(644, 18, 348, 9) + countGold(36, 117, 956, 9);
        const td = ctx.getImageData(440, 20, 136, 62).data;
        let drainScuffPx = 0;
        for (let i = 0; i < td.length; i += 4) if (td[i + 2] > 24 && td[i] > 16) drainScuffPx++;
        const surfaceZ = (px, py) => {
          const ap = apron.geometry.attributes.position; let best = null;
          for (let i = 0; i < ap.count; i += 3) {
            const xs = [ap.getX(i) + ox, ap.getX(i + 1) + ox, ap.getX(i + 2) + ox];
            const ys = [oz - ap.getZ(i), oz - ap.getZ(i + 1), oz - ap.getZ(i + 2)];
            if (px >= Math.min(...xs) - 1e-3 && px <= Math.max(...xs) + 1e-3 && py >= Math.min(...ys) - 1e-3 && py <= Math.max(...ys) + 1e-3) {
              const mz = Math.max(ap.getY(i), ap.getY(i + 1), ap.getY(i + 2));
              if (best === null || mz > best) best = mz;
            }
          }
          return best === null ? null : +best.toFixed(2);
        };
        return { cards: apronCards.map((c) => ({ side: c.side, lines: [...c.lines] })), leftCream: ctx.getImageData(190, 40, 1, 1).data[0] > 200, rightCream: ctx.getImageData(834, 40, 1, 1).data[0] > 200, rightScrollwork: apronScrollwork, rightGoldPx: gold, scallopSculpin: apronMotif, borderGoldPx, drainScuffPx, draws: Array.isArray(apron.material) ? apron.material.length : 1, wingLZ: surfaceZ(100, 31), wingRZ: surfaceZ(380, 31), sillZ: surfaceZ(243, 12), troughMidZ: surfaceZ(243, 45) };
      })(),
      rampFloor: (() => {
        if (!rampMesh || !rampMesh.geometry.attributes.position) return null;
        const rp = rampMesh.geometry.attributes.position, quads = Math.floor(rp.count / 6), hws = [];
        let maxStep = 0;
        for (let q = 0; q < quads; q++) {
          const b = q * 6;
          const hw0 = Math.hypot(rp.getX(b) - rp.getX(b + 1), rp.getZ(b) - rp.getZ(b + 1)) / 2;
          const hw1 = Math.hypot(rp.getX(b + 2) - rp.getX(b + 4), rp.getZ(b + 2) - rp.getZ(b + 4)) / 2;
          if (q > 0) maxStep = Math.max(maxStep, Math.abs(hw0 - hws[q - 1][1]));
          hws.push([+hw0.toFixed(2), +hw1.toFixed(2)]);
        }
        return { quads, hwStart: hws[0][0], hwMid: hws[Math.min(3, quads - 1)][0], hwEnd: Math.min(...hws.slice(0, 10).map((h) => h[1])), hwClimb: hws[Math.min(10, quads - 1)][0], maxStep: +maxStep.toFixed(3) };
      })(),
      flash: { lights: flashers.filter((l) => l.intensity > 0).map((l) => [+(l.position.x + ox).toFixed(1), +(oz - l.position.z).toFixed(1), Math.round(l.intensity)]), glow: glowSprite.visible ? [+(glowSprite.position.x + ox).toFixed(1), +(oz - glowSprite.position.z).toFixed(1), +glowSprite.material.opacity.toFixed(2)] : null } }; },
    /** For tests: how far the parts of each pop bumper stand from their places (mm, up), how bright its body is, the lowest point of it, and its flare on the floor (mm up, opacity). */
    bumperInfo() { scene.updateMatrixWorld(); const capAt = '#' + Array.from(decals.cap.image.getContext('2d').getImageData(60, 128, 1, 1).data.slice(0, 3), (v) => v.toString(16).padStart(2, '0')).join(''); return bumperObjs.map((b) => ({ emblem: b.emblem, capOwn: !!b.cap && b.cap.map === decals.caps[CAP_EMBLEMS.indexOf(b.emblem)] && bumperObjs.filter((q) => q.cap === b.cap).length === 1, capFont: decals.font.used.cap, capFontLoaded: decals.font.loaded, capCompact: capCompactShown, capCssPx, capSeat: CAP_STYLE.seat, body: b.body.length ? '#' + b.body[0].emissive.getHexString() : null, cap: capAt, capStep: capShown, toy: b.o.position.y, skirt: b.skirt ? b.skirt.position.y * b.o.scale.y : null, lit: b.mats.map((m) => m.emissiveIntensity), still: b.o.children.filter((n) => n !== b.skirt).map((n) => n.position.y), low: new THREE.Box3().setFromObject(b.o).min.y, flare: [+b.ring.position.y.toFixed(2), +b.ring.material.opacity.toFixed(3)] })); },
    /** For tests: the bathhouse name showing, its size (mm), and where it and what it must keep off lie on the canvas (CSS px boxes [x0, y0, x1, y1]). */
    nameInfo() {
      camera.updateMatrixWorld(); scene.updateMatrixWorld();
      const r = canvas.getBoundingClientRect(), on = (v) => { const q = v.clone().project(camera); return [(q.x + 1) / 2 * r.width, (1 - q.y) / 2 * r.height]; };
      const box = (pts) => { const s = pts.map(on); return [Math.min(...s.map((q) => q[0])), Math.min(...s.map((q) => q[1])), Math.max(...s.map((q) => q[0])), Math.max(...s.map((q) => q[1]))]; };
      const corners = (lo, hi) => { const out = []; for (const x of [lo.x, hi.x]) for (const y of [lo.y, hi.y]) for (const z of [lo.z, hi.z]) out.push(new THREE.Vector3(x, y, z)); return out; };
      const inTable = (x0, y0, x1, y1, h = 2) => box(corners(P(x0, y1, 0), P(x1, y0, h)));
      const R = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(nameSprite.scale.x / 2), U = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(nameSprite.scale.y / 2), c = nameSprite.position;
      const arl = ar ? new THREE.Box3().setFromObject(ar) : null;
      const top = on(c.clone().add(U)), bot = on(c.clone().sub(U));
      const px = nameFlashStrip ? LABEL_MIN_PX : nameSprite.visible ? +((Math.hypot(top[0] - bot[0], top[1] - bot[1]) * 84) / 128).toFixed(2) : 0;
      return { visible: nameSprite.visible || !!nameFlashStrip, name: nameFlashStrip ? nameFlashStrip.name : nameShown, opacity: nameFlashStrip ? nameFlashStrip.opacity : nameSprite.material.opacity,
        height: nameSprite.scale.y, width: nameSprite.scale.x, dock: nameFlashStrip ? 'strip' : 'band', house: nameHouse, px,
        rect: box([c.clone().add(R).add(U), c.clone().add(R).sub(U), c.clone().sub(R).add(U), c.clone().sub(R).sub(U)]),
        clear: { arlington: arl ? box(corners(arl.min, arl.max)) : null, lock: inTable(224, 600, 262, 662), reserve: inTable(383, 683, 428, 762) } };
    },
    /** For tests (W6-S4-03 / W3-S5-01): the live houses' tags as drawn: each one's name, centre (table mm), the height of its type on the canvas (CSS px, from
     * the projected plaque) and its box there (CSS px [x0, y0, x1, y1]); and the boxes they keep off, as nameInfo gives them. */
    tagInfo() {
      camera.updateMatrixWorld(); scene.updateMatrixWorld();
      const r = canvas.getBoundingClientRect(), on = (v) => { const q = v.clone().project(camera); return [(q.x + 1) / 2 * r.width, (1 - q.y) / 2 * r.height]; };
      const R = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), U = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      const tags = tagState.list.map((q) => {
        if (q.dock === 'strip') {
          return { name: BATHHOUSES[q.i].toUpperCase(), i: q.i, x: +q.x.toFixed(1), y: +q.y.toFixed(1), visible: q.i !== nameHouse, px: q.px, kind: tagState.hint ? 'hint' : 'live', dock: 'strip', side: q.side, rect: [0, 0, 0, 0] };
        }
        const sp = tagSprites[q.i], c = sp.position, hx = R.clone().multiplyScalar(sp.scale.x / 2), hy = U.clone().multiplyScalar(sp.scale.y / 2);
        const pts = [c.clone().add(hx).add(hy), c.clone().add(hx).sub(hy), c.clone().sub(hx).add(hy), c.clone().sub(hx).sub(hy)].map(on);
        const top = on(c.clone().add(hy)), bot = on(c.clone().sub(hy));
        return { name: BATHHOUSES[q.i].toUpperCase(), i: q.i, x: +q.x.toFixed(1), y: +q.y.toFixed(1), visible: sp.visible, px: +(Math.hypot(top[0] - bot[0], top[1] - bot[1]) / TAG_K).toFixed(2), kind: tagState.hint ? 'hint' : 'live', dock: q.dock || 'band', side: q.side,
          rect: [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))] };
      });
      return { mask: tagState.mask, liveMask: tagState.liveMask, hintMask: tagState.hintMask, layouts: tagState.layouts, projRev, fontRev, tags, clear: this.nameInfo().clear, canvas: [r.width, r.height] };
    },
    stripState() {
      const items = [];
      for (const q of tagState.list) if (q.dock === 'strip') items.push({ i: q.i, name: BATHHOUSES[q.i].toUpperCase(), side: q.side, flash: q.i === nameHouse });
      return { hint: tagState.hint, items, flash: nameFlashStrip };
    },
    bumpFonts() { bumpFontRev(); },
    collectMarkInfo() {
      const V = VALLEY_COLLECT_RING, vis = !!(scoopCollect && scoopCollect.visible);
      if (!vapHole) return { armed: false, visible: false, x: 0, y: 0, screen: [0, 0], rPx: 0 };
      const c = this.toScreen(vapHole.x, vapHole.y, V.z), e = this.toScreen(vapHole.x + vapHole.r + (V.rMid + V.rMid2) / 2, vapHole.y, V.z);
      return { armed: vis, visible: vis, x: vapHole.x, y: vapHole.y, screen: c, rPx: +Math.hypot(e[0] - c[0], e[1] - c[1]).toFixed(2) };
    },
    rescueMarkInfo() {
      const R = RESCUE_MARK, vis = !!(rescueMarks && rescueMarks.visible), mid = (R.band[0] + R.band[1]) / 2;
      return {
        active: vis, visible: vis,
        marks: rescueLamps.map((l) => {
          const c = this.toScreen(l.x, l.y, R.z), e = this.toScreen(l.x + l.size * mid, l.y, R.z);
          return { name: l.name, shape: 'arrow', visible: vis, x: l.x, y: l.y, screen: c, rPx: +Math.hypot(e[0] - c[0], e[1] - c[1]).toFixed(2) };
        }),
      };
    },
    highlightInfo() {
      return {
        returnId: arcs.visible ? arcs.userData.ball : null,
        rims: ballPool.filter((B) => B.rim.visible).length,
        ghosts: ballPool.reduce((n, B) => n + B.ghosts.filter((g) => g.visible).length, 0),
        floorDark: pfDark.value,
        rimColors: ballPool.filter((B) => B.rim.visible).map((B) => '#' + B.rim.material.color.getHexString()),
        rimOpacity: ballPool.filter((B) => B.rim.visible).map((B) => +B.rim.material.opacity.toFixed(3)),
        trailPts: ballPool.filter((B) => B.m.visible).map((B) => B.ghosts.filter((g) => g.visible).map((g) => [+(g.position.x + ox).toFixed(1), +(oz - g.position.z).toFixed(1)])),
      };
    },
    /** 'full' (default framing) or a close view {x, y, z, dist, pitch, yaw} in table mm and radians (review captures, attract). */
    /** The rendered (uploaded) brightness of a lamp's insert, for tests. */
    rimLevel(name) { const i = lamps.findIndex((l) => l.name === name); if (i < 0) return null; const ri = rimInst[i], c = new THREE.Color(); ri.mesh.getColorAt(ri.k, c); return ri.mesh.visible ? Math.max(c.r, c.g, c.b) : 0; },
    /** W6-S4-01: the Row houses whose rest pad and gold under-ring are drawn now (indices into BATHHOUSES), and whether those meshes show. */
    rowPadInfo() { return { drawn: BATHHOUSES.map((_, i) => i).filter((i) => (rowPad.mask >> i) & 1), visible: rowPad.pads.visible && rowPad.rings.visible, pad: ROW_PAD.pad, ring: ROW_PAD.ring, gold: ROW_PAD.gold }; },
    rimInfo() { return { blending: rimMeshes[0] ? (rimMeshes[0].material.blending === THREE.NormalBlending ? 'normal' : 'additive') : null }; },
    lampLevel(name) { const i = lamps.findIndex((l) => l.name === name); if (i < 0) return null; const li = lampInst[i], c = new THREE.Color(); li.mesh.getColorAt(li.k, c); return li.mesh.instanceColor.version > 0 ? Math.max(c.r, c.g, c.b) : 0; },
    setCamera(m) {
      camMode = m || 'full';
      const r = canvas.getBoundingClientRect();
      if (camMode === 'full') { fitCamera(camera.aspect); syncCapScale(r.width, r.height); return; }
      const look = P(m.x, m.y, m.z || 0), d = m.dist || 260, pitch = m.pitch ?? 0.85, yaw = m.yaw || 0;
      camera.position.set(look.x + Math.sin(yaw) * Math.sin(pitch) * d, look.y + Math.cos(pitch) * d, look.z + Math.cos(yaw) * Math.sin(pitch) * d);
      camera.lookAt(look); camera.userData.base = camera.position.clone(); placePullScale(); projRev++; syncCapScale(r.width, r.height);
    },
    resetVisual() {
      spinVel = 0; spinAngle = 0;
      if (spinPlate) spinPlate.rotation.x = 0;
      flap.rotation.x = 0; gateFall.at = -1;
      lastPlungerVis = 0;
      for (const tg of targets) tg.mesh.rotation.x = 0;
      for (const sb of slingBands) setSlingFlex(sb, 0);
      for (const s of SIDES) { slings[s].userData.tilt = 0; slings[s].quaternion.identity(); }
      for (const h of holeGlowList) { h.mesh.material.opacity = h.base; h.mesh.visible = h.base > 0.004; h.mesh.scale.setScalar(1); }
      moodState.key = 'none'; moodState.t0 = 0;
      moodState.fromC.set(LS.hemi.sky); moodState.fromKC.set(LS.key.color); moodState.fromK = LS.key.intensity; moodState.fromH = hemiBase(); moodState.settled = true;
      lastMoodScale = 1;
      hemi.color.set(LS.hemi.sky); key.color.set(LS.key.color); key.intensity = LS.key.intensity; hemi.intensity = hemiBase(); scene.environmentIntensity = LS.env;
      artState.id = ''; artState.t0 = 0; artState.level = MODE_ART.steady;
      for (const e of Object.values(artPlanes)) { e.a = 0; e.plane.visible = false; e.plane.material.opacity = 0; }
      artRing.visible = false; artRing.material.opacity = 0;
      nameSprite.visible = false; nameShown = ''; nameHouse = -1; nameFlashStrip = null;
      for (const sp of tagSprites) if (sp) sp.visible = false;
      tagState.mask = -1; tagState.list = [];
      if (scoopCollect) scoopCollect.visible = false;
      for (const l of flashers) l.intensity = 0;
      glowSprite.visible = false; glowSprite.material.opacity = 0;
      bigBuf.length = 0; spPts.length = 0; spN = 0; spMesh.count = 0; spMesh.visible = false;
      view.clearSparks();
      for (const B of ballPool) { B.lastId = -1; B.trailLen = 0; B.trailHead = 0; B.wasHeld = false; B.heldAt = -10; B.popAt = -10; }
      if (camera.userData.base) camera.position.copy(camera.userData.base);
      if (Q.cube) cubeAge = 1e9;
    },
    visualInfo() {
      const b = camera.userData.base;
      return {
        spinVel: +spinVel.toFixed(4),
        spinAngle: +spinAngle.toFixed(4),
        moodKey: moodState.key,
        moodT0: +moodState.t0.toFixed(4),
        moodScale: +lastMoodScale.toFixed(4),
        lights: { exposure: renderer.toneMappingExposure, env: +scene.environmentIntensity.toFixed(4), sky: '#' + hemi.color.getHexString(), hemi: +hemi.intensity.toFixed(4), key: +key.intensity.toFixed(4), rim: rim.intensity, gi: giLights.map((l) => Math.round(l.intensity)) },   // W3-S2-05: the lights as LIGHTING_SPEC sets them
        camOffset: b ? [+(camera.position.x - b.x).toFixed(3), +(camera.position.y - b.y).toFixed(3), +(camera.position.z - b.z).toFixed(3)] : [0, 0, 0],
        targetGlow: Object.fromEntries(targets.map((tg) => [tg.name, +tg.mesh.material.emissiveIntensity.toFixed(3)])),
        targetRecoil: Object.fromEntries(targets.map((tg) => [tg.name, +tg.mesh.rotation.x.toFixed(4)])),
        bumperGlow: bumperObjs.map((bp) => +(bp.mats[0] ? bp.mats[0].emissiveIntensity : 0).toFixed(3)),
        slingGlow: ['L', 'R'].map((s) => +slings[s].material.emissiveIntensity.toFixed(3)),
        slingFlex: slingBands.map((sb) => ({ side: sb.side, bow: +sb.lastFlex.toFixed(3), endDrift: +sb.endDrift.toFixed(4) })),
        slingTilt: ['L', 'R'].map((s) => +slings[s].userData.tilt.toFixed(4)),
        plungerVisPull: +lastPlungerVis.toFixed(2),
        balls: ballPool.filter((B) => B.m.visible).map((B) => ({ id: B.lastId, held: B.wasHeld, x: +(B.m.position.x + ox).toFixed(2), y: +(oz - B.m.position.z).toFixed(2), z: +B.m.position.y.toFixed(2) })),
        holeGlow: Object.fromEntries(holeGlowList.map((h) => [h.name, +h.mesh.material.opacity.toFixed(3)])),
      };
    },
    draw(G, alpha, lampOn, interp, o) {
      canvas.style.visibility = 'visible';
      const t = o.t, dt = Math.min(0.1, Math.max(0, t - lastT)), vdt = dt * (o.timeScale ?? 1); lastT = t;
      // governor (ignore long frames from test stepping; a test opts in with window.__GOVERNOR__ to measure what a player gets)
      if (!window.__TEST__ || window.__GOVERNOR__) {
        govern(dt, lastWork);
      }
      const w0 = performance.now();   // W6-S6-01: this draw's own work, for the governor's next frame
      if (pfFor !== pfKey() && (!view.quiet || view.quiet())) repaintPf();
      // flippers
      interp.flippers.forEach((f, i) => { flipperObjs[i].rotation.y = f.angle; flipperShadow(i, f.angle); });
      // balls (W4-S3-03: 6-sample ring-buffer trails + threat rim; W6-S5-07 / W4-S1-06: saucer capture ease-in with -5.5 mm Z drop, sim-anchored kickPrep rattle, 70 ms launch pop, 220 mm spin guard)
      const fx = o.effects;
      const kpAgeOf = (e) => (!o.clocked && e.startT != null && o.simT != null ? o.simT - e.startT : t - e.t);
      const threat = o.highlight && exposedReturn(interp.balls, shooterExit);
      arcs.visible = false;
      interp.balls.forEach((b, i) => {
        const B = getBall(i);
        B.m.visible = B.sh.visible = true;
        const sameBall = B.lastId === b.id;
        if (b.held && (!sameBall || !B.wasHeld)) {
          B.wasHeld = true; B.heldAt = t;
          const near = sameBall && Math.hypot(B.lastX - b.x, B.lastY - b.y) < 35;
          B.heldFromX = near ? B.lastX : b.x; B.heldFromY = near ? B.lastY : b.y;
        } else if (!b.held && sameBall && B.wasHeld) {
          B.wasHeld = false; B.popAt = t;
        } else if (!sameBall) {
          B.wasHeld = false; B.popAt = -10;
        }
        // W4-S1-02: the frame the simulation puts a ball from the wire or a ramp on the floor, its picture starts its landing (ballLandZ)
        if (!sameBall) { B.landAt = -10; B.landH = 0; }
        else if (b.layer === LAYER.FIELD && B.lastLayer !== LAYER.FIELD && !b.held) { B.landAt = t; B.landH = B.lastZ; }
        else if (b.layer !== LAYER.FIELD || t < B.landAt) B.landAt = -10;
        B.lastLayer = b.layer; B.lastZ = b.z;
        let rx = b.x, ry = b.y, rz = BALL_R + b.z;
        if (b.held) {
          const holdAge = Math.max(0, t - B.heldAt);
          const eu = o.reduced ? 1 : Math.min(1, holdAge / SAUCER_ANIM.easeDur), ease = 1 - Math.pow(1 - eu, 3);
          rx = B.heldFromX + (b.x - B.heldFromX) * ease;
          ry = B.heldFromY + (b.y - B.heldFromY) * ease;
          rz -= SAUCER_ANIM.drop * ease;
          const wb = G.w.balls.find((q) => q.id === b.id), hName = wb && wb.held ? G.T.swName[wb.held.sw] : null;
          const kp = !o.reduced && hName ? activeKickPrep(G, fx, hName, kpAgeOf) : null;
          if (kp && (kp.ball == null || kp.ball === b.id)) {
            const kpAge = kpAgeOf(kp), kpU = kpAge / (kp.dur ?? 0.16), amp = SAUCER_ANIM.rattle * (0.35 + 0.65 * kpU);
            rx += Math.sin(kpAge * 170) * amp;
            ry += Math.cos(kpAge * 145) * amp * 0.7;
            rz += 0.6 * kpU;
          }
        } else if (!o.reduced && t - B.popAt >= 0 && t - B.popAt < SAUCER_ANIM.popDur) {
          rz += SAUCER_ANIM.popZ * Math.sin(((t - B.popAt) / SAUCER_ANIM.popDur) * Math.PI);
        }
        if (!o.reduced && !b.held && B.landAt >= 0) rz = BALL_R + Math.max(b.z, ballLandZ(t - B.landAt, B.landH));   // b.z: a frame blended across the drop
        const drainDrop = !b.held && b.layer === LAYER.FIELD ? drainDropZ(rx, ry, T.drainY) : 0;   // W2-S3-05: drop visibly below the 4 mm apron lip into the recessed drain trough
        rz -= drainDrop;
        B.lastX = b.x; B.lastY = b.y;
        const p = P(rx, ry, rz, tmpA);
        if (sameBall && !b.held) {
          const dx = p.x - B.m.position.x, dz = p.z - B.m.position.z, d = Math.hypot(dx, dz);
          if (d > 0.01 && d < 220) B.m.quaternion.premultiply(tmpQ.setFromAxisAngle(tmpB.set(dz / d, 0, -dx / d), d / BALL_R));
        }
        B.m.position.copy(p); B.lastId = b.id;
        // W3-S2-01 / W2-S1-11: tight centered contact collar (+1.5/+1.5, 0.72 on floor; soft centered collar on ramp); on the wire the cast shadow lies on the floor below, fainter with height
        const BS = BALL_SHADOW, onRamp = b.layer === LAYER.RAMP, onWire = b.layer === LAYER.WIRE; B.z = b.z;
        const dropH = onWire ? b.z : 0;
        B.sh.position.set(p.x + BS.offset[0] + dropH * 0.3, (onRamp ? b.z : 0) + 0.6, p.z + BS.offset[1] + dropH * 0.2);
        B.sh.material.opacity = onWire ? BS.wire.at * Math.max(BS.wire.least, 1 - b.z / BS.wire.fade) : onRamp ? BS.ramp : BS.field * Math.max(0, 1 - drainDrop / 6);
        // Ring-buffer world-position history: clear on spawn/new ball id, saucer capture, seated plunger draw, or teleport (> 120 mm)
        if (b.held || b.seated) {
          B.trailLen = 0; B.trailHead = 0;
        } else if (!sameBall || B.trailLen === 0) {
          B.trail[0] = p.x; B.trail[1] = p.y - 1; B.trail[2] = p.z;
          B.trailHead = 0; B.trailLen = 1;
        } else {
          const hi = B.trailHead * 3, dist = Math.hypot(p.x - B.trail[hi], p.z - B.trail[hi + 2]);
          if (dist > 120) {
            B.trail[0] = p.x; B.trail[1] = p.y - 1; B.trail[2] = p.z;
            B.trailHead = 0; B.trailLen = 1;
          } else if (dist >= 1.5) {
            B.trailHead = (B.trailHead + 1) % TRAIL_RING;
            const ni = B.trailHead * 3;
            B.trail[ni] = p.x; B.trail[ni + 1] = p.y - 1; B.trail[ni + 2] = p.z;
            if (B.trailLen < TRAIL_RING) B.trailLen++;
          }
        }
        // the highlight: threat-tinted rim glow, 6-sample ring-buffered trail (none under reduced motion) and darker floor
        const hy = p.y - BALL_R + 0.9;
        B.rim.visible = !!o.highlight && drainDrop < 0.5; B.rim.position.set(p.x, hy, p.z);
        if (B.rim.visible) {
          if (interp.balls.length >= 2 && !b.held) {
            const isThreat = b === threat;
            if (isThreat) { arcs.position.copy(p); arcs.userData.ball = b.id; }
            B.rim.material.color.set(isThreat ? HIGHLIGHT.rimThreat : HIGHLIGHT.rimUpper);
            B.rim.material.opacity = HIGHLIGHT.rim;
          } else {
            B.rim.material.color.set(HIGHLIGHT.rimSingle);
            B.rim.material.opacity = HIGHLIGHT.rim;
          }
        }
        const sp = Math.hypot(b.vx || 0, b.vy || 0), tk = o.highlight && !o.reduced && !b.held ? Math.min(1, Math.max(0, (sp - HIGHLIGHT.trailMin) / (HIGHLIGHT.trailFull - HIGHLIGHT.trailMin))) : 0;
        const avail = B.trailLen > 1 ? B.trailLen - 1 : 0;
        for (let k = 0; k < B.ghosts.length; k++) {
          const g = B.ghosts[k];
          if (tk <= 0 || k >= avail) { g.visible = false; continue; }
          const slot = ((B.trailHead - (k + 1) + TRAIL_RING) % TRAIL_RING) * 3;
          g.visible = true;
          g.position.set(B.trail[slot], B.trail[slot + 1], B.trail[slot + 2]);
          g.scale.setScalar(1 - k * 0.11);
          g.material.opacity = HIGHLIGHT.trailOpacity * tk * (1 - k / (HIGHLIGHT.trailGhosts + 0.6));
        }
      });
      pfDark.value = o.highlight ? HIGHLIGHT.floorDark : 0;
      if (o.demo) { nameSprite.visible = false; nameFlashStrip = null; if (tagState.mask) nameTags(G, true, tagState.w, tagState.h); }
      else { const cr = canvas.getBoundingClientRect(); nameFlash(o.effects, o.t, o.reduced, cr.width); nameTags(G, false, cr.width, cr.height); }
      for (let i = interp.balls.length; i < ballPool.length; i++) { const B = ballPool[i]; B.m.visible = B.sh.visible = B.rim.visible = false; B.ghosts.forEach((g) => { g.visible = false; }); B.lastId = -1; B.trailLen = 0; B.trailHead = 0; B.wasHeld = false; B.heldAt = -10; B.popAt = -10; }
      // W6-S5-07 / W4-S1-06 / W4-S1-04: saucer/scoop under-cup glow ramps up during kickPrep anticipation only while the matching ball ID is held in that hole
      for (let hi = 0; hi < holeGlowList.length; hi++) {
        const hg = holeGlowList[hi];
        const kp = activeKickPrep(G, fx, hg.name, kpAgeOf);
        const kpU = kp ? (o.reduced ? 0.8 : Math.min(1, Math.max(0, kpAgeOf(kp) / (kp.dur ?? 0.16)))) : 0;
        const op = Math.min(1, hg.base + (kp ? 0.95 * kpU : 0));
        hg.mesh.material.opacity = op;
        hg.mesh.visible = op > 0.004;
        hg.mesh.scale.setScalar(kp && !o.reduced ? 1 + 0.25 * kpU : 1);
      }
      // lamps (W4-S3-04: dirty-checked GPU uploads — only upload instanceColor/Matrix when gain or rim state changes)
      lampMeshDirty.fill(0);
      let halosDirty = false;
      const LG = LAMP_GAIN, ldr = !Q.bloom;
      // W6-S4-02 (CD-WF6-18): in the Valley of the Vapors a lit shot arrow is `valleyArrow` times its gain, so under the Valley's brighter light the
      // arrows of "all shots lit" stay the brightest things on the table (with bloom; Low's LDR frame already shows a lit arrow at its brightest)
      const arrowK = G.mb && G.mb.kind === 'valley' && !G.mb.cooldown ? LG.valleyArrow : 1;
      for (let i = 0; i < lamps.length; i++) {
        const l = lamps[i], v = lampOn[l.name] || 0, li = lampInst[i];
        // post-wave-6 H3 (OQ-WF6-R3-05, CD-WF2-07): with bloom (High, Medium) an unhit Row insert is its plastic alone, as on the flat table: the
        // floor's glow (`floor`) is a lamp's from its first light, so the Row's plastics (playfield.js INSERT_ART.rowTint) carry its unlit contrast
        // against the room-lit painting round it. Low has no room light and its painting is dark: there the Row keeps the 0.28 plastic and the LDR
        // floor (`ldr[0]`) it had, which already stood 1.6:1 apart (a pale plastic over that glow crowded the houses a mode wants, W6-S4-01)
        const gain = v <= 0 && l.group === 'kick' ? 0 : v <= 0 && l.group === 'row' && !ldr ? 0 : ldr ? LG.ldr[0] + v * (LG.ldr[1] - LG.ldr[0]) : LG.floor + v * (l.group === 'row' ? LG.row : l.name === 'wizard' ? LG.wizard : l.shape === 'arrow' ? LG.shot * arrowK : LG.shot);   // target inserts sit under their name plates: kept below bloom clip
        if (Math.abs(gain - lampGainCache[i]) > 1e-5) {
          lampGainCache[i] = gain;
          li.mesh.setColorAt(li.k, tmpC.copy(lampBase[i]).multiplyScalar(gain));
          lampMeshDirty[li.mi] = 1;
        }
        const hg = v * (l.group === 'spa' ? 0.75 : 0.2);
        if (Math.abs(hg - haloGainCache[i]) > 1e-5) {
          haloGainCache[i] = hg;
          halos.setColorAt(i, tmpC.copy(lampBase[i]).multiplyScalar(hg));
          halosDirty = true;
        }
      }
      for (let m = 0; m < lampMeshes.length; m++) if (lampMeshDirty[m]) lampMeshes[m].instanceColor.needsUpdate = true;
      if (halosDirty) halos.instanceColor.needsUpdate = true;
      const rimVis = !!o.rim;
      for (let m = 0; m < rimMeshes.length; m++) rimMeshes[m].visible = rimVis;
      if (rimVis) {
        rimMeshDirty.fill(0);
        const rSrc = o.rimOn || lampOn;
        for (let i = 0; i < lamps.length; i++) {
          const l = lamps[i], ri = rimInst[i], on = (rSrc[l.name] || 0) > RIM_LIT ? 1 : 0;
          if (on !== rimOnCache[i]) {
            rimOnCache[i] = on;
            ri.mesh.setMatrixAt(ri.k, on ? rimBase[i] : ZERO_M);
            ri.mesh.setColorAt(ri.k, tmpC.setRGB(on, on, on));
            rimMeshDirty[ri.mi] = 1;
          }
        }
        for (let m = 0; m < rimMeshes.length; m++) if (rimMeshDirty[m]) { rimMeshes[m].instanceMatrix.needsUpdate = true; rimMeshes[m].instanceColor.needsUpdate = true; }
      }
      // W6-S4-01 / W2-S5-01: wanted Row houses' pads and rings, plus quiet open-play hint rings, uploaded only when masks change
      { let mask = 0; for (const i of rowWanted(G)) mask |= 1 << i;
        if (mask !== rowPad.mask) {
          rowPad.mask = mask;
          for (let k = 0; k < rowLamps.length; k++) { const on = (mask >> k) & 1; rowPad.pads.setMatrixAt(k, on ? rowPad.padAt[k] : ZERO_M); rowPad.rings.setMatrixAt(k, on ? rowPad.ringAt[k] : ZERO_M); }
          rowPad.pads.instanceMatrix.needsUpdate = rowPad.rings.instanceMatrix.needsUpdate = true;
          rowPad.pads.visible = rowPad.rings.visible = mask !== 0;
        }
        const hMask = o.demo || mask ? 0 : rowOpenHintMask(G);
        if (hMask !== rowPad.hintMask) {
          rowPad.hintMask = hMask;
          for (let k = 0; k < rowLamps.length; k++) rowPad.hintRings.setMatrixAt(k, ((hMask >> k) & 1) ? rowPad.ringAt[k] : ZERO_M);
          rowPad.hintRings.instanceMatrix.needsUpdate = true;
          rowPad.hintRings.visible = hMask !== 0;
        } }
      if (scoopCollect) scoopCollect.visible = !o.demo && valleyCollectArmed(G);
      if (rescueMarks) rescueMarks.visible = !o.demo && multiballRescueActive(G);
      const run = chaseStates(G, o.reduced);
      chase.visible = !!run;
      if (run) { run.forEach((v, i) => chase.setColorAt(i, tmpC.copy(chaseGold).multiplyScalar(1.3 * v))); chase.instanceColor.needsUpdate = true; }
      // targets flash, drop & base-pivoted 9 deg leaf-spring recoil (W4-S2-02 newest-first scan; W6-S5-07)
      const srch = lastFx(fx, (e) => e.k === 'search' && t - e.t >= 0 && t - e.t < 0.16);
      const srchK = srch ? (o.reduced ? 0.45 : 1 - (t - srch.t) / 0.16) : 0;
      for (const tg of targets) {
        tg.mesh.visible = !G.w.drops[tg.seg];
        const hit = lastFx(fx, (e) => e.k === 'flash' && e.name === tg.name && t - e.t >= 0 && t - e.t < 0.25);
        tg.mesh.material.emissiveIntensity = hit ? 1.4 * snapFade((t - hit.t) / 0.25) : 0;
        tg.mesh.rotation.x = !o.reduced && hit ? -targetRecoilRad(t - hit.t) : 0;
      }
      // bumpers: lit from inside in the springs' colour, teal at 100 F to white-gold at 143 F (W3-S2-02), and the pool's light with them
      const th = thermal(springHeat(G)), capStep = Math.round(springHeat(G) * CAP_STEPS);
      for (const b of bumperObjs) for (const m of b.body) { m.emissive.set(th.glow); m.color.set(th.body); }
      if (capStep !== capShown) { capShown = capStep; decals.repaintCap(thermal(capStep / CAP_STEPS).cap, capCompactShown); }   // in steps: a picture is drawn again only when the heat moves a step
      for (const r of ripple) r.mesh.material.color.set(AMBIENT.lake.color).lerp(tmpC.set(th.glow), POOL_WARM * springHeat(G));
      bumperObjs.forEach((b, i) => {
        const hit = lastFx(fx, (e) => e.k === 'flash' && e.name === 'bumper' + (i + 1) && t >= e.t && t < e.until);
        const still = o.reduced || (hit && hit.still), fixed = still || (hit && hit.heldLight);
        const u = hit ? (t - hit.t) / 0.18 : 1;
        const k = Math.max(hit ? (fixed ? 0.55 : snapFade(u)) : 0, srchK * 0.4);
        for (const m of b.mats) m.emissiveIntensity = !still && fixed ? 3.5 : 0.3 + k * 3.2;
        // Light only the struck cap's own finish (emissiveMap keeps dark enamel seat & emblem contrast intact, and gives Low tier's unlit cap its internal backlight).
        if (b.cap) b.cap.emissive.setHex(tierName === 'low' ? (still && hit ? 0xf5cc88 : 0xd8be94) : (still && hit ? 0x8c6238 : 0x201810));
        // only the skirt goes down; the base is bolted to the floor and stays. W4-S1-01: held down by the solenoid, then up on its spring (bumperSkirtK)
        if (b.skirt) b.skirt.position.y = still ? 0 : -Math.max(hit ? bumperSkirtK(t - hit.t) : 0, srchK * 0.4) * BUMPER_SKIRT.drop / 1000;
        if (b.ring) { b.ring.material.opacity = k * 0.85; b.ring.scale.setScalar(fixed ? 1 : hit ? 0.72 + 1.15 * snapOut(u) : 1 + srchK * 0.3); }
      });
      // W4-S3-04: consume single arbitrated accent list (highest priority peak in slot 0, <=2 distinct switch accents)
      bigBuf.length = 0;
      const accents = o.accents || arbitrateAccents(fx, t, o.reduced);
      const big = bigBuf, wantFlash = Math.max(flashers.length, Q.glow ? 1 : 0);
      if (!o.reduced) {
        for (let i = 0; i < accents.length && big.length < wantFlash; i++) big.push(accents[i].e);
      }
      for (const k of kickers) {   // the kicker's own glow: up at once, out over flashS (held steady, then off, under reduced motion) + search solenoid twitch
        const e = lastFx(fx, (q) => q.k === 'kickback' && q.side === k.side && t - q.t >= 0 && t - q.t < KICKER.flashS);
        k.glow = Math.max(e ? (o.reduced ? 1 : snapFade((t - e.t) / KICKER.flashS)) : 0, srchK * 0.55); k.mat.emissiveIntensity = 2.2 * k.glow;
      }
      flashers.forEach((l, i) => {
        const e = big[i];
        if (!e || o.reduced) { l.intensity = 0; return; }
        const swKey = e.sw || e.hole || e.name || '', isBump = /^bumper/.test(swKey), isHole = swKey === 'lock' || swKey === 'vapors' || !!e.hole;
        const isBig = e.k === 'climax' || e.k === 'burst', f = isBig ? FL.big : e.k === 'search' ? FL.search : FL.hit;
        const k = snapFade((t - e.t) / f.s), pos = flashAt(e);
        P(pos.x, pos.y, FL.h, l.position); l.intensity = f.light * k * (isBump ? (isBig ? 0.45 : 0.22) : isHole ? 0.68 : 1);
      });
      const ge = big[0];
      if (Q.glow && ge && !o.reduced) {
        const swKey = ge.sw || ge.hole || ge.name || '', isBump = /^bumper/.test(swKey), isHole = swKey === 'lock' || swKey === 'vapors' || !!ge.hole;
        const isBig = ge.k === 'climax' || ge.k === 'burst', f = isBig ? FL.big : ge.k === 'search' ? FL.search : FL.hit;
        const u = (t - ge.t) / f.s, k = snapFade(u), pos = flashAt(ge);
        P(pos.x, pos.y, isBump ? BUMPER_COLLAR.h + 2 : isHole ? 1.8 : FL.glowH, glowSprite.position);
        glowSprite.material.depthTest = isBump || isHole;
        glowSprite.material.opacity = f.glow * k * (isHole ? 0.55 : 1);
        glowSprite.scale.setScalar((isBig ? (isHole ? 140 : 185) : 150) * (0.72 + 0.45 * snapOut(u)));
        glowSprite.visible = true;
      } else glowSprite.visible = false;
      // W4-S3-02 / W4-S3-04: pooled spark bursts driven strictly from arbitrated accents (<= 48 active sparks, 1 draw call, zero per-frame allocations)
      if (o.reduced) {
        if (spActive > 0) view.clearSparks();
      } else {
        const hdr2 = Q.bloom ? 1.15 : 0.92, hdr3 = Q.bloom ? 1.65 : 0.95;
        for (let i = 0; i < accents.length; i++) {
          const e = accents[i].e;
          if (e.sparked || t - e.t < 0 || t - e.t > 0.15) continue;
          if (e.k === 'climax' || e.k === 'burst') {
            e.sparked = true;
            const pos = flashAt(e), isBump = /^bumper/.test(e.sw || e.name || '');
            const col = e.name === 'boil' ? th.glow : e.name === 'wizard' ? '#d4a6ff' : e.name === 'extraBall' ? '#7dde7a' : '#ffd877';
            spawnSparks(pos.x, pos.y, isBump ? 14 : 26, 16, 240, 0.42, col, hdr3, isBump ? 26 : 0);
          } else if (e.k === 'kickback') {
            e.sparked = true;
            const pos = flashAt(e);
            spawnSparks(pos.x, pos.y, 16, 10, 190, 0.30, '#8ff08a', hdr2);
          } else if (e.k === 'flash') {
            e.sparked = true;
            const pos = flashAt(e), isBump = !!(e.name && e.name.startsWith('bumper'));
            const col = isBump ? th.glow : e.name === 'slingL' ? '#ff7a5c' : e.name === 'slingR' ? '#3fe0c5' : '#ffd877';
            const n = isBump ? 8 : e.name && e.name.startsWith('bh') ? 6 : 7;
            spawnSparks(pos.x, pos.y, isBump ? 14 : 22, n, 175, 0.26, col, hdr2, isBump ? 26 : 0);
          }
        }
        let out = 0;
        for (let i = 0; i < SPARK_MAX; i++) {
          if (!spAlive[i]) continue;
          const age = spAge[i] + vdt;
          if (age >= spDur[i]) { spAlive[i] = 0; continue; }
          spAge[i] = age;
          const u = age / spDur[i], ex = snapOut(u), fade = snapFade(u), span = spDur[i] * 0.45 * ex;
          const px = spX0[i] + spVx[i] * span, py = spY0[i] + spVy[i] * span, pz = Math.max(2, spZ0[i] + spVz[i] * span - 180 * age * age);
          spPos[out * 3] = px - ox; spPos[out * 3 + 1] = pz; spPos[out * 3 + 2] = oz - py;
          spCol[out * 3] = spR[i] * fade; spCol[out * 3 + 1] = spG[i] * fade; spCol[out * 3 + 2] = spB[i] * fade;
          out++;
        }
        spActive = out;
        sparks.visible = out > 0;
        spGeo.setDrawRange(0, out);
        if (out > 0) { spGeo.attributes.position.needsUpdate = true; spGeo.attributes.color.needsUpdate = true; }
      }
      // W1-S5-03 / W3-S2-04 / W4-S3-03 / W4-S3-04: localized impact specular catch from arbitrated accents, clipped tightly to static metal rails with dimmer neighboring recess
      {
        let sc = 0;
        seenSw3d.length = 0; spPts.length = 0;
        const gain = o.reduced ? 0.36 : Q.bloom ? 0.82 : 0.6;
        for (let i = 0; i < accents.length && sc < 6; i++) {
          const e = accents[i].e, age = t - e.t, sp = age >= 0 && impactSpec(e, th);
          if (!sp || age >= sp[0]) continue;
          const pos = flashAt(e), near = nr3(pos.x, pos.y);
          if (!near.length) continue;
          const base = snapFade(age / sp[0]) * gain, d0 = near[0].d || 0;
          for (let ni = 0; ni < near.length && sc < 6; ni++) {
            const sg = near[ni], att = ni === 0 ? 1 : Math.max(0.3, 0.58 - (sg.d - d0) / 140), lv = base * att;
            tmpC.set(sp[1]).multiplyScalar(lv);
            spMesh.setMatrixAt(sc, tmpM.compose(P(sg.mx, sg.my, sg.z, tmpA), tmpQ.setFromEuler(tmpE.set(0, sg.ang, 0)), tmpS.set(Math.min(sg.len, 34), 1, 3.8)));
            spMesh.setColorAt(sc, tmpC);
            spPts.push([+sg.mx.toFixed(1), +sg.my.toFixed(1), +lv.toFixed(3)]);
            sc++;
          }
        }
        spN = sc; spMesh.count = sc; spMesh.visible = sc > 0;
        if (sc > 0) { spMesh.instanceMatrix.needsUpdate = true; spMesh.instanceColor.needsUpdate = true; }
      }
      const shimmer = (m) => (o.reduced ? 0 : Math.sin(t * 3 + m.id));   // the lit windows and neon: steady, at their middle level, under reduced motion
      stepToyGlow(glowMats, t, o.reduced);
      // spinner (W6-S5-07: pendulum gravity-restoring torque + low-speed flutter damping so plate always settles vertical)
      for (const e of fx) if (e.k === 'spin' && !e.used) { e.used = true; spinVel += e.n * 3.5 * (e.dir || 1); }
      if (o.reduced) {
        spinVel = 0; spinAngle = 0;
      } else if (vdt > 0 && (spinVel !== 0 || spinAngle !== 0)) {
        spinSt.angle = spinAngle; spinSt.vel = spinVel; spinnerStep(spinSt, vdt); spinAngle = spinSt.angle; spinVel = spinSt.vel;
      }
      if (spinPlate) spinPlate.rotation.x = spinAngle;
      // the lane gate: a ball going out holds it open, then it swings shut
      // W4-S1-01: it falls shut from where the last ball left it and bounces off its stop (gateCloseAngle); shut at once under reduced motion
      if (gateOpen(interp.balls)) { flap.rotation.x = GATE.open; gateFall.at = -1; }
      else if (o.reduced || flap.rotation.x === 0) { flap.rotation.x = 0; gateFall.at = -1; }
      else { if (gateFall.at < 0 || t < gateFall.at) { gateFall.at = t; gateFall.from = flap.rotation.x; } flap.rotation.x = gateCloseAngle(gateFall.from, t - gateFall.at); }
      // plunger (W6-S5-07 / W3-P-N03: shared interp.plungerPull from main.js + 120 ms release rebound, strictly clamped to [0, maxPull])
      const pl = G.w.plunger;
      const hitPl = lastFx(fx, (e) => e.k === 'plungerHit' && t - e.t >= 0 && t - e.t < PLUNGER_ANIM.reboundDur);
      let visPull = interp.plungerPull != null ? interp.plungerPull : (interp.cancelPull || pl.pull);
      if (visPull === 0 && pl.pull === 0 && !pl.holding && !o.reduced && hitPl) {
        const ha = t - hitPl.t;
        visPull = PLUNGER_ANIM.reboundAmp * Math.exp(-20 * ha) * Math.abs(Math.sin(ha * 52));
      }
      visPull = Math.max(0, Math.min(pl.maxPull, visPull));
      lastPlungerVis = visPull;
      const ps = plungerSpan(pl, visPull);
      P(plX, pl.y - visPull - PLUNGER.tip / 2, PLUNGER.z, plungerTip.position);
      P(plX, (ps.from + ps.to) / 2, PLUNGER.z, plungerRod.position); plungerRod.scale.y = ps.len;
      P(plX, (ps.from + ps.to) / 2, PLUNGER.z, plungerSpring.position); plungerSpring.scale.y = ps.squeeze;
      // the springs warm from 100 F to 143 F: steam stays subordinate and recycles strictly inside its visible drawRange (W4-S3-04)
      const heat = G.f ? Math.max(0, Math.min(1, (G.f.springTemp - 100) / 43)) : 0, boiling = !!(G.f && G.f.boilUntil > G.t), SM = AMBIENT.steam;
      const steamShown = Math.max(1, Math.ceil(Q.steam * (boiling ? 1 : SM.countCold + (1 - SM.countCold) * heat)));
      if (o.reduced) { if (!veil) layVeil(); }
      else {
        veil = false;
        const puffN = Math.min(8, Math.max(6, Math.floor(Q.steam / 4)), steamShown);
        for (let i = fx.length - 1; i >= 0; i--) {
          const e = fx[i];
          if (e.k !== 'steam' || e.still || e.heldLight || e.puffed || t - e.t < 0 || t - e.t > 0.25) continue;
          e.puffed = true;
          const srcIdx = Math.max(0, Math.min(steamSources.length - 1, e.i | 0));
          for (let k = 0; k < puffN; k++) {
            const idx = steamCursor % steamShown; steamCursor = (steamCursor + 1) % steamShown;
            sSrc[idx] = srcIdx; sLife[idx] = 0.01 + steamRnd() * 0.05;
            steamPuffs++;
          }
        }
        for (let i = 0; i < Q.steam; i++) {
          sLife[i] += vdt * (0.35 + (i % 7) * 0.04);
          if (sLife[i] > 1) { sLife[i] = 0; sSrc[i] = (i * 7 + Math.floor(t * 3)) % steamSources.length; }
          steamAt(i, t);
        }
        sGeo.attributes.position.needsUpdate = true;
        sGeo.attributes.color.needsUpdate = true;
      }
      steam.material.opacity = boiling ? SM.boil : SM.cold + (SM.hot - SM.cold) * heat;
      sGeo.setDrawRange(0, steamShown);
      // the lake: the two layers of light drift past each other (still under reduced motion, hidden on the lowest tier)
      for (const r of ripple) {
        r.mesh.visible = tierName !== 'low';
        if (r.mesh.visible && !o.reduced) { r.tex.offset.x = (r.tex.offset.x + r.speed[0] * vdt) % 1; r.tex.offset.y = (r.tex.offset.y + r.speed[1] * vdt) % 1; }
      }
      // slingshot plastics flash & tilt along kick normal + corner-anchored rubber flex (W4-S2-02 newest-first; W6-S5-07)
      for (let si = 0; si < SIDES.length; si++) {
        const side = SIDES[si], pl = slings[side];
        const hit = lastFx(fx, (e) => e.k === 'flash' && e.name === 'sling' + side && t - e.t >= 0 && t - e.t < 0.2);
        const hk = Math.max(hit ? snapFade((t - hit.t) / 0.2) : 0, srchK * 0.45);
        pl.material.emissiveIntensity = SLING_GLOW.rest + SLING_GLOW.kick * hk;
        const tilt = !o.reduced && hit && t - hit.t < SLING_FLEX.tiltDur
          ? SLING_FLEX.tiltRad * Math.sin(((t - hit.t) / SLING_FLEX.tiltDur) * Math.PI * 1.5) * Math.pow(1 - (t - hit.t) / SLING_FLEX.tiltDur, 1.35)
          : 0;
        pl.userData.tilt = tilt;
        pl.quaternion.setFromAxisAngle(pl.userData.tiltAxis, tilt);
        const fk = o.reduced ? 0 : Math.max(hit && t - hit.t < SLING_FLEX.dur ? Math.sin(((t - hit.t) / SLING_FLEX.dur) * Math.PI) : 0, srchK * 0.45);
        for (let bi = 0; bi < slingBands.length; bi++) if (slingBands[bi].side === side) setSlingFlex(slingBands[bi], SLING_FLEX.bow * fk);
      }
      // mood lighting per mode and multiball (lerped, never strobing; W4-S2-02: anchor moodState.t0 = G.t on every moodKey change)
      const mood = G.mb && !G.mb.cooldown ? MOOD_MB[G.mb.kind] : G.mode ? MOOD_MODE[G.mode.id] : null;
      // W6-S4-02: a mood with a `lift` (mood[3]) adds it to its share while its painting is shown at the reveal's strength, eased down with the
      // painting as it settles to the multiball floor (artState.level, last frame's), so the field does not dip while the painting opens over it
      const reveal = mood && mood[3] && artState.id ? Math.max(0, Math.min(1, (artState.level - MODE_ART.multi) / (MODE_ART.reveal - MODE_ART.multi))) : 0;
      const share = mood ? mood[1] + (mood[3] || 0) * reveal : 1;
      const moodKey = mood ? (G.mb && !G.mb.cooldown ? 'mb:' + G.mb.kind : 'mode:' + G.mode.id) : 'none';
      if (moodKey !== moodState.key) { moodState.key = moodKey; moodState.t0 = G.t; moodState.fromC.copy(hemi.color); moodState.fromKC.copy(key.color); moodState.fromK = key.intensity; moodState.fromH = hemi.intensity; moodState.settled = false; if (Q.cube) cubeAge = 1e9; }
      if (G.t < moodState.t0) moodState.t0 = G.t;
      const mk = Math.min(1, Math.max(0, (G.t - moodState.t0) / LS.mood.fadeS));
      if (mk === 1 && !moodState.settled) { moodState.settled = true; if (Q.cube) cubeAge = 1e9; }   // the reflection follows the lights: as they begin to change, and as they have
      hemi.color.copy(moodState.fromC).lerp(tmpC.set(mood ? mood[0] : LS.hemi.sky), mk);
      key.color.copy(moodState.fromKC).lerp(tmpC.set(mood && mood[2] ? mood[2] : LS.key.color), mk);   // W6-S4-02: a mood with a key colour of its own (the Valley's gold) warms the key; the others keep it
      key.intensity = moodState.fromK + (LS.key.intensity * share - moodState.fromK) * mk;
      hemi.intensity = moodState.fromH + (hemiBase() * share - moodState.fromH) * mk;
      const moodScale = moodState.fromK / LS.key.intensity + (share - moodState.fromK / LS.key.intensity) * mk;
      lastMoodScale = moodScale;
      const pulse = !o.reduced && lastFx(fx, (e) => e.k === 'flash' && !e.still && !e.heldLight && /^bumper/.test(e.name || '') && t - e.t >= 0 && t - e.t < GI.pulseS) ? GI.pulse : 1;
      for (const l of giLights) l.intensity = l.userData.base * moodScale * pulse;
      scene.environmentIntensity = LS.env * moodScale;   // the room reflections dim with the lights
      // camera shake (nudge, tilt, a small kick on bumper hits); none with reduced motion
      // mode art, the tower and the Arlington's windows
      { const want = modeArtFor(G), k = o.reduced ? 1 : Math.min(1, dt / MODE_ART.fadeS), ke = o.reduced ? 1 : Math.min(1, dt / MODE_ART.easeS);
        // its strength: the reveal while the mode opens, then steady (W2-S1-02); none of it eases under reduced motion
        const shown = want && !o.demo ? want : '';
        if (shown !== artState.id || G.t < artState.t0) { artState.id = shown; artState.t0 = G.t; }
        const settled = o.reduced || G.t - artState.t0 >= MODE_ART.fadeS + MODE_ART.introS, steady = G.mb && !G.mb.cooldown ? MODE_ART.multi : MODE_ART.steady;
        const level = settled ? steady : MODE_ART.reveal;
        artState.level = o.reduced ? level : artState.level + (level - artState.level) * Math.min(1, dt / MODE_ART.settleS);
        artTint.value = 1 - MODE_ART.mood * (1 - moodScale);
        let most = 0;
        for (let ai = 0; ai < artList.length; ai++) { const [id, e] = artList[ai], goal = id === shown ? 1 : 0; e.a += Math.max(-k, Math.min(k, goal - e.a)); e.plane.visible = e.a > 0.004; e.plane.material.opacity = smooth01(e.a) * artState.level; most = Math.max(most, e.a); }
        artRing.material.opacity = smooth01(most) * MODE_ART.frame; artRing.visible = most > 0.004;   // W4-S1-03: the cross-fade on a smoothstep (e.a is its linear clock)
        const lvl = Math.max(0, Math.min(3, (G.f && G.f.towerLevel) || 0)), f = G.f || {};
        prog.tower += (lvl - prog.tower) * ke;
        if (tw) { const i = Math.floor(prog.tower), j = Math.min(3, i + 1), u = prog.tower - i, mix = (arr) => arr[i] + (arr[j] - arr[i]) * u, drops = towerDrops(prog.tower); twParts.forEach((o, k) => { o.position.y = twAt[k] - drops[Math.min(k, 2)] / 1000; }); twDeck.scale.setScalar(mix(MODE_ART.towerDeck)); prog.towerGlow = mix(MODE_ART.towerGlass); for (const m of beaconMats) m.emissiveIntensity = mix(MODE_ART.towerBeacon); if (towerHalo) { const cr = mix(MODE_ART.towerCrown); towerHalo.position.y = 102 - drops[2]; towerHalo.scale.setScalar(mix(MODE_ART.towerCrownSize)); towerHalo.material.opacity = cr; towerHalo.visible = cr > 0.004; } }
        for (const m of towerGlass) m.emissiveIntensity = (prog.towerGlow || 0.9) * (0.92 + 0.08 * shimmer(m));
        const locks = Math.max(0, Math.min(2, f.locks || 0)), arlGoal = G.mb && G.mb.kind === 'arlington' ? MODE_ART.arlMulti : MODE_ART.arlGlass[locks] + (f.lockLit && !o.reduced ? MODE_ART.arlLockLit * (0.5 + 0.5 * Math.sin(t * 4)) : 0);
        prog.arl += (arlGoal - prog.arl) * ke;
        for (const m of arlGlass) m.emissiveIntensity = prog.arl * (0.94 + 0.06 * shimmer(m));
        // the lamps at the mouth of its lane: warm, and brighter while a lock is lit
        prog.lock += ((f.lockLit && !G.mb ? LOCK_LAMP.lit : LOCK_LAMP.standby) - prog.lock) * ke;
        lockAt.forEach((_, i) => { lockLamps.setColorAt(i, tmpC.copy(lockGold).multiplyScalar(prog.lock)); lockHalos.setColorAt(i, tmpC.copy(lockGold).multiplyScalar(prog.lock * LOCK_LAMP.halo)); });
        lockLamps.instanceColor.needsUpdate = lockHalos.instanceColor.needsUpdate = true;
        // its roof: a lantern a lock, and the wash over them; both pulse gold in Arlington Multiball
        const LW = LANDMARKS.wash;
        const multi = G.mb && G.mb.kind === 'arlington', beat = multi && !o.reduced ? 0.72 + 0.28 * Math.sin(t * 2 * Math.PI * LW.hz) : 1;
        prog.wash += ((multi ? LW.multi : LW.locks[locks] + (f.lockLit ? LW.lit : 0)) - prog.wash) * ke;
        wash.material.opacity = prog.wash * beat; wash.visible = !!ar && wash.material.opacity > 0.004;
        LANDMARKS.lanterns.forEach((_, i) => lanterns.setColorAt(i, tmpC.copy(lanternGold).multiplyScalar(LANDMARKS.lantern * (multi ? beat : lampOn['lockLamp' + i] || 0)).add(lanternDark)));
        lanterns.instanceColor.needsUpdate = true;
        // the bathhouses: each one's windows and roof go with its insert
        houses.forEach((h, i) => roofs.setColorAt(i, tmpC.copy(houseGold).multiplyScalar(LH.glow * (lampOn[h.lamp] || 0))));
        if (houses.length) roofs.instanceColor.needsUpdate = true;
        for (const h of houses) for (const m of h.glass) m.emissiveIntensity = (LH.standby + (LH.lit - LH.standby) * (lampOn[h.lamp] || 0)) * (0.94 + 0.06 * shimmer(m)); }
      const base = camera.userData.base;
      if (base) {
        camera.position.copy(base);
        const kick = lastFx(fx, (e) => e.k === 'flash' && !e.still && !e.heldLight && /^bumper/.test(e.name || '') && t - e.t >= 0 && t - e.t < 0.08);
        if (kick && !o.reduced) { const k = 1 - (t - kick.t) / 0.08; camera.position.y -= 1.2 * k; }
        const kb = lastFx(fx, (e) => e.k === 'kickback' && t - e.t >= 0 && t - e.t < 0.16);
        if (kb && !o.reduced) { const u = 1 - (t - kb.t) / 0.16, k = u * u; camera.position.y -= 1.8 * k; camera.position.z += 2.0 * k; camera.position.x += (kb.side === 'L' ? 1 : -1) * 1.4 * k; }
        const cl = lastFx(fx, (e) => e.k === 'climax' && t - e.t >= 0 && t - e.t < 0.18);
        if (cl && !o.reduced) { const k = snapFade((t - cl.t) / 0.18); camera.position.y -= 2.4 * k; camera.position.z += 1.6 * k; }
        const sh = lastFx(fx, (e) => (e.k === 'shake' || e.k === 'tilt') && t - e.t >= 0 && t - e.t < (e.k === 'tilt' ? 0.34 : 0.25));
        if (sh && !o.reduced) {
          // W4-S2-02: age-anchored quadratic ease-out recoil in camera space (the point helper maps (x, y, h) to (x - ox, h, oz - y))
          // nudgeL (cabinet left -X) -> initial camera +X; nudgeR (+X) -> -X; nudgeU (cabinet up -Z) -> +Z (zero X swing); tilt -> multi-axis shudder
          const dur = sh.k === 'tilt' ? 0.34 : 0.25, age = Math.max(0, t - sh.t), u = 1 - age / dur, env = u * u;
          if (sh.k === 'tilt') {
            camera.position.x += Math.cos(age * 52) * 5.0 * env;
            camera.position.z += Math.cos(age * 39 + 0.5) * 4.0 * env;
          } else {
            const recoil = Math.cos(age * 36) * env, d = sh.dir;
            if (d === 'nudgeL' || d === 'left') camera.position.x += 4.5 * recoil;
            else if (d === 'nudgeR' || d === 'right') camera.position.x -= 4.5 * recoil;
            else camera.position.z += 4.5 * recoil;
          }
        }
      }
      // refresh the ball's reflection map (hide balls first so they don't reflect themselves)
      cubeAge++;
      passCalls.cube = 0;
      if (cubeAge > (Q.cube || 1e8)) {   // a tier with no count of its own (low): once
        cubes++;
        cubeAge = 0;
        for (const B of ballPool) B.m.visible = false;
        steam.visible = false;
        gMesh.visible = false;
        const wasSp = spMesh.visible;
        spMesh.visible = false;
        renderer.info.autoReset = false; renderer.info.reset();
        cubeCam.update(renderer, scene);
        passCalls.cube = passCalls.lastCube = renderer.info.render.calls;
        renderer.info.autoReset = true;
        steam.visible = true;
        gMesh.visible = true;
        spMesh.visible = wasSp;
        interp.balls.forEach((b, i) => { ballPool[i].m.visible = true; });
      }
      arcs.visible = !!threat;
      renderer.info.autoReset = false; renderer.info.reset();
      if (composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
        passCalls.main = renderer.info.render.calls;
        passCalls.mainTris = renderer.info.render.triangles;
        passCalls.bloom = passCalls.output = 0;
      }
      passCalls.total = renderer.info.render.calls + passCalls.cube;
      renderer.info.autoReset = true;
      lastWork = performance.now() - w0;
      perf3d.drawMs = lastWork; if (lastWork > perf3d.drawMaxMs) perf3d.drawMaxMs = lastWork;
    },
  };
  return view;
  } catch (err) {
    freeModels(); if (scene) disposeObj(scene); if (envRT) envRT.dispose(); if (renderer) renderer.dispose();
    if (err === ABORT) return null;
    throw err;
  }
}

function shapeOf(THREE, kind, r) {
  const s = new THREE.Shape();
  if (kind === 'arrow') { s.moveTo(r, 0); s.lineTo(-r * 0.6, r * 0.65); s.lineTo(-r * 0.25, 0); s.lineTo(-r * 0.6, -r * 0.65); s.closePath(); }
  else if (kind === 'rect') { s.moveTo(-r, -r * 0.45); s.lineTo(r, -r * 0.45); s.lineTo(r, r * 0.45); s.lineTo(-r, r * 0.45); s.closePath(); }
  else if (kind === 'triangle') { s.moveTo(0, r); s.lineTo(r * 0.9, -r * 0.7); s.lineTo(-r * 0.9, -r * 0.7); s.closePath(); }
  else if (kind === 'star') { for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r; i ? s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); } s.closePath(); }
  else s.absarc(0, 0, r, 0, Math.PI * 2, false);
  return s;
}

function softTexture(THREE) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); return t;
}

// W3-S3-03: procedural tiling walnut wood-grain + subtle antique-brass corner/edge wear for the cabinet body and rails (zero external assets, 256x256 <= 400k px budget)
function woodTexture(THREE) {
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'), im = g.createImageData(N, N), TAU = Math.PI * 2;
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      // seamless periodic walnut cathedral grain (high frequency so repeat(1,1) keeps fine grain & places brass wear at actual cabinet corners)
      const warp = 0.12 * Math.sin(2 * TAU * u) + 0.05 * Math.sin(4 * TAU * u + 1.1) + 0.025 * Math.cos(6 * TAU * u - 0.7);
      const rings = 0.5 + 0.5 * Math.sin(TAU * (v * 16 + warp * 5.2));
      const fine = 0.5 + 0.5 * Math.sin(TAU * (v * 64 + 0.6 * warp) + 0.6 * Math.sin(TAU * 4 * u));
      const pore = Math.pow(Math.max(0, Math.sin(TAU * (v * 42 + 0.3 * Math.sin(TAU * 6 * u)))), 8);
      const tone = 0.60 + 0.36 * Math.pow(rings, 0.75) + 0.14 * fine - 0.24 * pore;
      const i = (y * N + x) * 4;
      im.data[i] = Math.max(0, Math.min(255, Math.round(62 * tone)));
      im.data[i + 1] = Math.max(0, Math.min(255, Math.round(37 * tone)));
      im.data[i + 2] = Math.max(0, Math.min(255, Math.round(21 * tone)));
      im.data[i + 3] = 255;
    }
  }
  g.putImageData(im, 0, 0);
  // subtle oiled-walnut edge shading & antique-brass corner wear patina at the four cabinet corners
  const edge = g.createLinearGradient(0, 0, 0, N);
  edge.addColorStop(0, 'rgba(176,134,54,0.14)'); edge.addColorStop(0.04, 'rgba(18,9,4,0.16)');
  edge.addColorStop(0.5, 'rgba(0,0,0,0)');
  edge.addColorStop(0.96, 'rgba(18,9,4,0.16)'); edge.addColorStop(1, 'rgba(176,134,54,0.14)');
  g.fillStyle = edge; g.fillRect(0, 0, N, N);
  for (const cx of [0, N]) for (const cy of [0, N]) {
    const wear = g.createRadialGradient(cx, cy, 1, cx, cy, 22);
    wear.addColorStop(0, 'rgba(196,154,66,0.52)');
    wear.addColorStop(0.45, 'rgba(168,128,50,0.24)');
    wear.addColorStop(1, 'rgba(168,128,50,0)');
    g.fillStyle = wear; g.fillRect(0, 0, N, N);
    // subtle antique-brass corner miter accent
    const sx = cx === 0 ? 1 : -1, sy = cy === 0 ? 1 : -1;
    g.strokeStyle = 'rgba(202,160,68,0.52)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(cx + sx * 14, cy + sy * 2); g.lineTo(cx + sx * 2, cy + sy * 2); g.lineTo(cx + sx * 2, cy + sy * 14); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// the saucer's cup: chrome seen from above, bright at the far wall and dark in the middle, with a warm lamp's light on the near one
function cupTexture(THREE) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 70, 6, 64, 64, 64);
  gr.addColorStop(0, '#0a0a0e'); gr.addColorStop(0.3, '#1d1e24'); gr.addColorStop(0.62, '#6d737d'); gr.addColorStop(0.84, '#c9ced6'); gr.addColorStop(1, '#565b64');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  g.lineCap = 'round'; g.lineWidth = 7; g.strokeStyle = 'rgba(255,255,255,0.75)'; g.beginPath(); g.arc(64, 64, 49, -2.3, -0.85); g.stroke();
  g.lineWidth = 9; g.strokeStyle = 'rgba(255,176,74,0.6)'; g.beginPath(); g.arc(64, 64, 45, 0.6, 2.5); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// code-drawn decals: bumper caps (spring motif), the Vapors sign panel, the spinner plate
function makeDecals(THREE) {
  const tex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  // a picture with lettering in the display face: painted now, and again once the face has loaded if it had not (a canvas never waits for a font)
  // (font, a test hook: the face each was last painted in, and whether it had loaded by then)
  const fontReady = () => !document.fonts || document.fonts.check(`700 16px ${DISPLAY}`), letters = [], font = { used: {}, loaded: fontReady() };
  const lettered = (w, h, draw) => {
    const paint = (g) => { draw(g, w, h); font.loaded = fontReady(); }, t = tex(w, h, paint);
    t.userData.paint = () => { const g = t.image.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); paint(g); t.needsUpdate = true; };
    letters.push(t.userData.paint);
    return t;
  };
  if (!font.loaded) document.fonts.load(`700 16px ${DISPLAY}`).then(() => { if (fontReady()) letters.forEach((f) => f()); }, () => {});
  // the caps (W3-S1-04 / W3-S5-07): shared hardware.js emblems (springs, mountain, bathhouse) with dark-enamel separation, dark enamel seat for 143°F at play scale,
  // simplified single-silhouette emblem at compact phone scale (< CAP_COMPACT_PX), and 4-stop thermal enamel ground preserved at (60, 128)
  let capCols = ['#2fbfae', '#1f7f78', '#0f3f44'], capCompact = false;
  const paintCap = (g, w, [c0, c1, c2], kind, compact) => {
    const r = w / 2;
    const gr = g.createRadialGradient(r, r, 10, r, r, r); gr.addColorStop(0, c0); gr.addColorStop(0.7, c1); gr.addColorStop(1, c2);
    g.fillStyle = gr; g.fillRect(0, 0, w, w);
    g.strokeStyle = '#ffd877'; g.lineWidth = 8; g.beginPath(); g.arc(r, r, r - 10, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 3; g.beginPath(); g.arc(r, r, r - 26, 0, Math.PI * 2); g.stroke();
    g.save(); g.translate(0, w); g.scale(1, -1);   // the cap top's UVs run upside down in V
    const capFont = `700 48px ${DISPLAY}`; font.used.cap = capFont;
    if (compact) {
      g.fillStyle = CAP_STYLE.seat; g.beginPath(); g.arc(r, r, 62, 0, Math.PI * 2); g.fill();
      g.strokeStyle = CAP_STYLE.seatRim; g.lineWidth = 2.5; g.stroke();
      drawCapEmblem(g, kind, r, r, 48, { compact: true, mode: '3d' });
    } else {
      drawCapEmblem(g, kind, r, r - 44, 52, { compact: false, mode: '3d' });
      const pw = 164, ph = 66, px = r - pw / 2, py = r + 14, pr = 22;
      g.fillStyle = CAP_STYLE.seat;
      g.beginPath(); if (g.roundRect) g.roundRect(px, py, pw, ph, pr); else g.rect(px, py, pw, ph); g.fill();
      g.strokeStyle = CAP_STYLE.seatRim; g.lineWidth = 2.5; g.stroke();
      g.fillStyle = CAP_STYLE.text; g.font = capFont; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('143°F', r, r + 48, 138);
    }
    g.restore();
  };
  const caps = CAP_EMBLEMS.map((kind) => lettered(256, 256, (g, w) => paintCap(g, w, capCols, kind, capCompact))), cap = caps[0];
  const repaintCap = (cols, compact = capCompact) => { capCols = cols; capCompact = !!compact; caps.forEach((t) => t.userData.paint()); };
  // the Vapors marquee: a wide horizontal panel facing the player (W5-S2-02: unified Rokkitt Bold + geometric sans)
  const sign = lettered(512, 150, (g, w, h) => {
    g.fillStyle = '#1a0f22'; g.fillRect(0, 0, w, h);
    g.translate(0, h); g.scale(1, -1);   // the marquee's UVs run bottom-up
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = '#ff5f7a'; g.shadowBlur = 14; g.fillStyle = '#ffd0d8'; g.font = `italic 700 44px ${SANS_FONT}`; font.used.signSub = g.font;
    g.fillText('The', w * 0.17, h * 0.5);
    g.shadowColor = '#3fffe8'; g.fillStyle = '#d8fffa'; g.font = `700 96px ${DISPLAY}`; font.used.sign = g.font;
    g.fillText('VAPORS', w * 0.6, h * 0.54, w * 0.68);
  });
  const spinner = tex(256, 96, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#1d3550'); gr.addColorStop(0.5, '#2f5878'); gr.addColorStop(1, '#1d3550');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    // a spinning flag shows both faces, so it carries a symmetric motif rather than words: racing-silk diamonds
    g.fillStyle = '#ffd877'; for (let i = 0; i < 7; i++) { const x = 18 + i * 37; g.beginPath(); g.moveTo(x, h / 2); g.lineTo(x + 16, 10); g.lineTo(x + 32, h / 2); g.lineTo(x + 16, h - 10); g.closePath(); g.fill(); }
    g.fillStyle = '#d4af37'; g.fillRect(0, 0, w, 6); g.fillRect(0, h - 6, w, 6);
  });
  // the bat from above, pivot to the left, as its UVs lie: they fill the body, which is the bat less FLIP_INSET all round (the rubber's ring is
  // outside it, W3-S1-01). In the bat's own millimetres: a gold line inside its tapered edge, and SPA CITY in the game's display face, Rokkitt
  // Bold (CD-WF0-03), between the pivot and the tip, turned on the right bat so both read upright
  const bat = (turn) => {
    const t = lettered(512, 128, (g, w, h) => {
      const R = 13, r = 6.5, L = 87, I = FLIP_INSET, kx = w / (L + R + r - 2 * I), ky = h / (2 * (R - I));
      g.setTransform(kx, 0, 0, ky, (R - I) * kx, h / 2);
      g.fillStyle = '#ece6da'; g.fillRect(-R, -R, L + R + r, 2 * R);
      const lean = Math.acos((R - r) / L), edge = I + 1.6;
      g.strokeStyle = '#c9a050'; g.lineWidth = 1.2; g.beginPath(); g.arc(0, 0, R - edge, lean, -lean); g.arc(L, 0, r - edge, -lean, lean); g.closePath(); g.stroke();
      g.translate(44, 0); if (turn) g.rotate(Math.PI);
      g.fillStyle = '#a9432c'; g.font = `700 9.5px ${DISPLAY}`; font.used.bat = g.font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('SPA CITY', 0, 0.5, 58);
    });
    t.flipY = false; return t;
  };
  const flipper = bat(false), flipperR = bat(true);
  const slingArt = (base, accent) => tex(256, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, base); gr.addColorStop(1, accent); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,236,190,0.85)'; g.lineWidth = 3;
    for (let r = 30; r < 360; r += 26) { g.beginPath(); g.arc(w * 0.5, h * 1.05, r, Math.PI, 2 * Math.PI); g.stroke(); }   // deco sunrise
    g.lineWidth = 6; g.strokeStyle = 'rgba(255,255,255,0.7)';
    for (let i = 0; i < 3; i++) { g.beginPath(); for (let y = 0; y <= 70; y += 4) g.lineTo(w * (0.38 + i * 0.12) + Math.sin(y / 9 + i) * 6, h * 0.62 - y); g.stroke(); }   // steam wisps
    g.strokeStyle = '#d4af37'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
  });
  const sling = { L: slingArt('#ff7a5c', '#a02a1a'), R: slingArt('#3fbfb5', '#1a5f66') };
  return { cap, caps, sign, spinner, flipper, flipperR, sling, repaintCap, font };
}
