# Spa City Pinball: core mechanics

Step C of `shared/SESSION-BRIEF.md`. The foundation every later milestone builds on.

## 1. Layers of the program
```
input (keys, touch, gamepad; event timestamps)
   │  queueInput(t)
   ▼
sim/physics.js ──events──► sim/rules.js ──callouts, lamps, scores──► ui (DMD, HUD) · audio · gfx
   ▲   fixed 120 Hz × 8 substeps          seeded rng                     three.js reads positions, interpolates
   └── sim/table.js (compiled from sim/table-spa-city.js)
```
`src/js/sim/` has no DOM and no three.js. Node tools (`tools/flow.mjs`, `tools/shot-map.mjs`,
`tools/balance.mjs`) and Node tests import it directly.

## 2. Loop and timing
- **Fixed tick** `TICK = 1/120 s`, `SUB = 8` substeps (`DT ≈ 1.04 ms`). At the speed cap (6.5 m/s) the ball
  moves 6.8 mm per substep, half its radius, so it cannot pass through a wall (capsule radius ≥ 2.5 mm plus
  the 13.5 mm ball).
- **Accumulator:** the main loop adds real elapsed time (clamped to 0.1 s after a hitch), runs whole ticks,
  and the renderer interpolates ball and flipper poses between the last two ticks. Speed never depends on
  frame rate.
- **Input timing:** a key or touch event carries `event.timeStamp`. The loop converts it to sim time and calls
  `queueInput(w, t, fn)`; the flip lands on the exact substep. (Without this, flip timing snapped to 8 ms and
  shot angles jumped by up to 60 mm at mid-table.)
- **Slow motion:** ball-save rescue requests a visual-only relief time scale (`0.35×` for `0.5 s`, easing back to
  `1.0×` over the final `180 ms`, while physics and `autoLaunch` stay at `1.0×`, `CD-WF4-01`; never in tests unless
  asked). Reduced motion disables it.
- **Pause** stops the accumulator. `__game.step(n)` runs n ticks while paused and returns the tick synchronously. The harness’s awaited game step also waits for a queued ball-boundary write. Closing before the browser grants the save lock leaves the last committed boundary in force.
- **Resume beat** (`W6-S5-03`): Resume (the button, Esc, P or Start) closes the menu and brings the sound back at once; if a ball is
  loose on the table (not held, not in the shooter lane) the table stays still for `0.8 s` more with READY on the display, and the
  first flip, plunge or nudge starts it at once (the press is applied). No beat for a ball in the lane, in the demo, or under
  `__game.resume()`; `__game.readyMs` sets its length for tests.

## 3. Physics model (`physics.js`)
Units mm and s; +y up the table; gravity along the playfield `G_TABLE = 1350 mm/s²` (about 7.9°).

| Element | Model |
|---|---|
| Ball | r 13.5 mm, semi-implicit Euler, rolling damping 0.03/s, speed cap 6.5 m/s, `layer` bit (1 field, 2 ramp, 4 wire), `z` from the ramp profile |
| Walls | capsule segments (radius = rail half-width) per kind: WALL e 0.3, RUBBER e 0.5–0.7, SLING (kicks 1.1 m/s along its normal above 160 mm/s), TARGET (switch), GATE (one-way), DROP |
| Contact | push out along the normal; restitution on relative normal speed with falloff `e = e0 / (1 + max(0, v−600)/2600)`; contacts slower than 40 mm/s don't bounce, slower than 150 mm/s get no friction (a rolling ball keeps rolling); impacts get Coulomb friction |
| Flippers | tapered capsule (r 13 → 6.5 mm, 87 mm long), stroke 54°, coil acceleration 2600 rad/s² to 32 rad/s, return 1500 rad/s² to 24 rad/s, e 0.58, f 0.14, end-of-stroke stop. Kinematic: ball response uses the surface velocity `ω × r` at the contact |
| Pop bumpers | circle; any contact throws the ball out at ≥ 1.5 m/s, 60 ms refire guard (cooldown lives on the world so games stay isolated, `W1-RF-01`) |
| Plunger | kinematic tip in the shooter lane; hold pulls back at 40 mm/s to 50 mm, release drives it up at up to 1.75 m/s (e 0.25) along the `SKILL_KNOTS` curve (soft A to hard S; minimum launch 0.70 always clears the lane, `CD-WF0-06`; a quick tap under 4 mm fires at 0.85) |
| Triggers | segments the ball centre crosses: rollovers, the spinner (reports crossing speed), layer changes (`[from, to]` along the normal and back) |
| Holes | saucers that capture a ball under a speed limit; rules kick it out (`kickOut`) |
| Ramp | centre line with a height per point; off layer 1 the ball takes `G_RAMP·slope` along the line and its `z` |
| Ball-ball | equal-mass impulse, e 0.9 |
| Broadphase | 48 mm grid of segment and circle ids |

Determinism: no `Math.random` in `sim/`; the same inputs at the same sim times give the same outcome.

## 4. Table (`table-spa-city.js` → `table.js`)
A JS spec of walls, circles, flippers, triggers, holes, ramps and named switches, compiled to flat arrays and a
grid. Lower playfield mirror-symmetric about x = 242.5. Feature placement comes from `tools/shot-map.mjs`.
Gates on the table: containment fuzz (`tools/flow.mjs`, 4,000 seeded drops all drain, none stuck or escaped)
and shot coverage (every feature reached from both flippers over inlane, drop and cradle feeds).

## 5. State model
One serializable object, `game` (rules) plus `physics.snapshot(w)`:
```js
{
  scene: 'attract' | 'game' | 'bonus' | 'over',
  player: { score, ball, ballsPerGame, extraBalls, bonusX, tilted, warnings, eb, skillShots },
  ball: { saveUntil, skillLane, inLane, kb: { outL, outR }, mbRestart, ... },
  features: { spa: [0,0,0], springTemp, boilUntil, row: [8 x 0|1], rowsDone, towerLevel, fifth, locks, locksLit, lockLit,
              ebsLit, ebLit, mysteryLit, modesPlayed: [6 x 0|1], modesWon: [6 x 0|1], held, modeCarry, roundModeBonus, wizardLit },
  mode: { id, progress, need, phase, lit, left, paused, clockPaused, data } | null,
  mb: null | { kind, ... },
  physics: { tick, balls: [...], flippers: [...], plunger, drops, cool },
  seed
}
```

## 6. Rules engine (`rules.js`)
- Consumes physics events (`roll`, `target`, `bumper`, `sling`, `spinner`, `hole`, `drain`, `flipHit`) once per
  tick, updates the state, and emits presentation cues: `{callout, dmd, lamp, sound, shake, score}`.
- Ball lifecycle: serve to the plunger → ball save (starts when the ball leaves the lane: 10 s on Standard, 20 s on Easy,
  none on Expert; 15 s, 20 s and none after a multiball starts; it always runs its full time and is not shortened by
  switch hits) → drain → end-of-ball bonus (skippable by a flipper press after 0.8 s) → next ball or game over → match → initials entry.
- Skill shot: one top lane lit at plunge; landing in it within 4 s scores it.
- Outlane kickbacks: 1 per side per ball on Standard (`CD-WF0-05`), 5 on Easy, none on Expert.
- Modes and multiballs: active mode clocks pause while every live ball is held in a saucer or riding the Mountain Tower ramp or wireform (`W6-S3-04`); a mode drained with progress is held over for the next Vapors start (`W1-S2-06`); dropping to one ball in Arlington or Grand Soak opens a once-per-multiball 10 s Restart Multiball hurry-up (`W1-S4-07`); Valley of the Vapors timeout enters a single-ball cooldown before advancing to Round 2+ (`W1-P-N01`).
- Interim until the WF-1 geometry move lifts every house over 0.03 (`W6-S3-02`, owner decision OQ-WF6-R3-02): `ROW_WEIGHT` (rules.js) is each bathhouse's widest aim window (`ROW_AIM` in table-spa-city.js, from `tools/shot-map.mjs --aim`) over the 0.03 floor, capped at 1. The Raid draws its targets by it (`pickRow`; a house with no window is never drawn and the Round 1+ shift steps past it) and Bathhouse Soak steps past a pair with no house at the floor (`soakAimed`). With every house at the floor it changes nothing, and it is removed then.
- Tilt: each nudge adds to a bob value that decays 0.9/s on Standard (1.6/s on Easy, 0.8/s on Expert); above 2.0 a
  warning (2 warnings on Standard, 3 on Easy, 1 on Expert), and the next one tilts the ball (flippers dead, no bonus).
- Ball search: if every ball has been still for 5 s outside a saucer or the shooter lane, the rules pulse the
  bumpers and saucers, then nudge the stuck ball.
- Full rules and scoring in `PRD.md` §4.

## 7. Input
| Action | Keyboard | Touch | Gamepad |
|---|---|---|---|
| Left flipper | Left Shift, Z, ← | tap and hold the lower left half of the table | LB / LT |
| Right flipper | Right Shift, /, → | tap and hold the lower right half of the table | RB / RT |
| Plunger | hold Space / Enter / ↓, release (quick tap launches) | hold Launch, then let go (a quick tap launches) | A (hold) |
| Nudge | X (left), . (right), ↑ (up) | tap the top part of the table (left, middle or right), or tap two fingers together on one side | Y or stick flick |
| Start / menu / mute | Enter / Esc, P / M | menu & speaker buttons | Start / Back |
Mouse: click the lower left or right half of the table to flip; a click in the top part of the table (left,
middle or right) or a middle-click nudges. Repeated nudges earn tilt warnings, then a tilt. Times come from
event timestamps; held keys use `keydown`/`keyup` only (auto-repeat ignored).

## 8. Rendering
- **Layer 1** `<canvas id="gl">`: three.js r186 (classic-script vendor bundle). Near-overhead camera (pitch
  about 18° off vertical), `NeutralToneMapping`, soft shadows from a key spot, `RoomEnvironment` PMREM for
  reflections (chrome ball, rails), MeshPhysical clearcoat playfield, emissive inserts that bloom
  (`UnrealBloomPass`, threshold above the playfield's brightest lit colour), a code-built colour grade.
- **Layer 2** DOM/CSS: DMD panel (a 128×32 canvas through a dot shader), backglass, HUD, menus.
- Quality tiers (high, medium, low) chosen at start from a GPU probe and adjusted by a frame governor that
  ignores frames longer than 0.2 s; a 2D canvas fallback renders the same sim when WebGL is missing.
- Render is interpolated between the last two sim ticks.

## 9. RNG
`sim/rng.js` (mulberry32). Used for mystery awards, mode order offers, the attract show and match digits.
`__game.seed(n)` reseeds.

## 10. Save format (`localStorage`, all wrapped in try/catch)
- `hsg-pinball:settings` `{v:1, sound, music, ambience, volume, sfxVol, musicVol, ambienceVol, motion, balls, difficulty, practice, tier, textScale, ballGlow, haptics, callouts, litRim, tipsSeen, keys?, tierLearned?}`
- `hsg-pinball:scores` / `hsg-pinball:scores5` `{v:1, table:[{initials, score, date, difficulty, runId?}]}` (3-ball and 5-ball Top-10 tables partitioned by difficulty, seeded with fictional defaults)
- `hsg-pinball:stats` `{v:1, games, score, best, bestWins, earned, facts, ...}` (`bestWins`: the most of the four modes one game won; a record from before it starts at what its tallies prove)
- `hsg-pinball:daily` `{v:1, days, longest}` (a Daily game counts on the day it was dealt, even when it ends after midnight, while that day is in the kept history)
- `hsg-pinball:resume` `{v:1, practice, difficulty, daily, rng, skillLane, player, features, owner?}` (single-use crash recovery, `CD-WF6-02`)
- `hsg-pinball:pending` `{v:1, score, difficulty, balls, date, runId?, daily?, legacy?, more?}` (a qualifying score whose initials are not in yet: offered again on the next visit; cleared when the row is added or the finished game is left in the app)
A ball-boundary save belongs to the game that wrote it. Continue must consume the displayed boundary before the next ball starts. If the browser refuses the write, retry Continue or confirm a fresh game.
Outstanding offers retain their original division, UTC finish date and dealt Daily date. The first remains in the original v1 fields, with additional offers in `more`. A sessionStorage hint identifies the tab’s preferred offer. All score data stays in localStorage.
An unsuccessful submission leaves the initials editable. Try again retries the same finish. Skip initials dismisses it. A saved row carries the finish ID so a failed cleanup cannot add it twice.
A save written by a newer version (`v > 1`) is left untouched and the visit runs in memory only (`CD-WF0-01`). The game runs with storage blocked.

## 11. `window.__game` hooks
`seed(n)`, `getState()`, `setState(s)`, `isIdle()`, `step(n)`, `pause()`, `resume()`, `scene(name)`,
`newGame(opts)`, and `act(name, …)` with: `flip(side, down)`, `flipAt(side, ms)`, `plunge(strength)`,
`nudge(dir)`, `placeBall(x, y, vx, vy, layer)`, `clock(ms)` (freeze the render clock for captures),
`tier(name)`, `mode(id)` (start a mode), `lamps(name)` (light show), `award(name)`, `camera(name)`.
`backGuard(opts)` → `{android, armed, onEntry, live, arms, caught}`: the Android Back guard (§ REPORT 2026-12-10); `{android: true|false}`
turns the Android behaviour (the guard and the `html.android` edge insets) on or off, `{arm: true}` arms it now if a game is on.
Full contract in `DEV-PLAN.md` §3.
