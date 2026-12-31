# Spa City Pinball: mechanics test campaign

Modelled on `games/mahjong/TEST-CAMPAIGN.md`: fuzz the engine against a shadow model, soak it with whole games,
walk the edge cases, and give every defect a regression test. Tests live in `tests/campaign.test.mjs` (plus the
physics fuzz in `tests/m1.test.mjs` and `tools/flow.mjs`).

```bash
node shared/test-harness/run.mjs . --file campaign --slow
node tools/flow.mjs --n 4000 --seed 2026
```

## What runs
| Area | Test | Scale | Result |
|---|---|---|---|
| Physics containment | m1 › AC1, `tools/flow.mjs` | 4,000 seeded drops at random positions and velocities | all drain; 0 stuck, 0 escaped, 0 inside walls |
| Tunnelling | m1 › AC2 | 1,500 shots at the 6.5 m/s speed cap, flippers up and down | 0 escapes |
| Three-ball physics | campaign › three-ball fuzz | 600 runs × 6 s | no escapes, no overlaps deeper than 4 mm |
| Rules vs shadow model | campaign › state-fuzz | 40 games, ~15,000 random switch events plus drains, nudges, flips and saucer kicks | 6,250 simple-switch scores checked, 0 mismatches; invariants held (score finite and non-negative, multiplier 1–5, spring 100–143 °F, locks ≤ 2, tower ≤ 3, ball within the game, mode timers bounded, no NaN balls) |
| Soak | campaign › 150 bot games (`--slow`) | 150 skill-0.9 games (1,610 simulated minutes; median 558 s, p90 1,171 s, longest 1,944 s, 1 over 30 minutes) | every game ends; 0 stalls, 0 exceptions (spread tracked as line 16 beside OQ-WF6-R3-04) |
| Long-session soak (W6-S6-05, `--slow`) | pipeline-w6-b01 › a long session leaks nothing | one of everything, then ten 150 s attract games with three forced multiballs, a Valley and two tier cycles (high, low, 2d, medium, high), desktop and mobile | GPU geometries back where they were before the ten games and textures at their post-boot count; heap within 4 MB; a 60 s frame window logged |
| Shot coverage | m1 › AC3, `tools/shot-map.mjs` | 3 feeds × 2 flippers × ~1 ms flip steps | every feature reached; ramp, orbit, Vapors and lock from both flippers |
| Determinism | m1 › AC5 | 60 s scripted game twice | identical snapshots |
| Edge cases | campaign › edge tests | see below | pass |

## Edge cases walked
- Drain while the Vapors holds the ball for a mode intro (the mode ends and counts as played).
- Tilt during multiball: flippers dead, saucers still eject, balls drain, the ball ends.
- Game over while a mode runs: no mode left behind.
- Extra ball after a tilted ball: shoot again, untilted.
- Plunger pulled with no ball in the lane: nothing happens.
- Lock shot during a multiball: no lock.
- Pause while holding a flipper: released, and stays released after resume.
- Keys while a menu is open: ignored; Esc backs out of settings to the pause menu.

## Defects found by the campaign
| # | Defect | Fix | Regression test |
|---|---|---|---|
| C1 | A tilted ball that entered a saucer was never kicked out: the game hung | saucers eject (without scoring) when tilted; tilting releases held balls | campaign › tilt in multiball |
| C2 | After a tilt, balls resting in the shooter lane were never launched, so the ball could not end | a tilted table auto-plunges the lane; multiball feeds wait for a clear lane instead of stacking balls | campaign › tilt in multiball |
| C3 | Pausing while a flipper key was held left the flipper up (key-up arrived while paused) | pause releases flippers and plunger | campaign › pause during a held flip |
| C4 | Race: a flip queued for a later substep fired after the pause released it | pause clears pending timed inputs | campaign › pause during a held flip (3 repeat runs) |
| C5 | Esc could not close the pause menu (menu-open key filter swallowed it) | Esc always reaches the app; backs out of sub-screens | m2 › AC20, campaign › menus |
| C6 | Windows, both Shift keys: the second Shift's keydown arrives flagged as a repeat and was ignored (that flipper did not rise), and the first Shift released sends no keyup at all (its flipper stayed up). Confirmed with real `keybd_event` input in Edge | a repeat for a key not yet down counts as a press; any key event that reports Shift up releases every Shift still recorded as down | input › Windows dual-Shift reports |
| C7 | A press late in a frame longer than 100 ms was stamped later than its own release (the frame steps at most 0.1 s, the event mapping did not cap), and the time-sorted queue ran the release first: the flipper stuck up. 7 of 48 stalled press/release pairs on v1.0.0 | the event offset is capped like the frame step; queued inputs for one flipper apply in arrival order | input › a press late in a stalled frame; input › release queued earlier (Node) |
| C8 | A key released while a menu was open stayed recorded as down, so its first press after resume was ignored | key state is tracked whatever has the keys; only the dispatch is gated | input › a key released behind the pause menu |
| C9 | A quick tap of Launch or Space drew about 4 mm of plunger: the ball never left the lane | a release under 6 mm of pull (about 150 ms) fires at 0.85, like a launch button | input › quick plunger tap |
| C10 | Losing focus, or the mouse leaving Launch, played plunger and flipper-down sounds with nothing held | only held keys are released on blur; the plunger sounds only when it was drawn | input suite (sound list) |

## Input (v1.0.1)
`tests/input.test.mjs` covers the input path end to end: synthetic key events shaped exactly like real Windows
dual-Shift input, real Playwright Shift keys, 48 press/release pairs each landing at the end of a 110–250 ms stalled
frame, a key released behind the pause menu, release sounds on focus loss, flip latency at 1× and 4× CPU throttle,
and the plunger tap. On v1.0.0 six of the eight fail; on v1.0.1 all pass.

One Windows limit remains and no browser can see past it: while one Shift is held, releasing the other sends
nothing until both are up. Z and / (or the arrows) have no such limit; the help screen says so.

## Owner-tracked targets
The balance and shot-window targets (wf-6 CONTRACT sections 4 and 5) are gates: `npm run balance:check` (part of
`npm run verify` and the CI check) and `tests/pipeline-w2-b08` / `tests/pipeline-w5-b01` fail when one is missed. For this
release the owner moved the lines below out of verify (STANDARDS ruling 79). They are listed, not loosened: each keeps its
number, is measured on every run and printed as `owner-tracked (<decision>)`, and `npm run balance:targets` still exits 1
while any of them is missed. The list is `OWNER_TRACKED` in `tools/balance.mjs`; `tests/pipeline-w5-b01` pins it exactly.
Every other target (ball time and side drains off the gate runs their lines name, reach, rotated reach, the Arlington, the
Boil, the ramp and Reserve window floors, the other four houses, the orbit and Vapors keep list) stays in verify.

Each line's value is shown across three columns to separate instrument changes from table changes (STANDARDS rulings 83 and 96):
the pre-Wave-2 reading (`7aba2fb`, old instrument, from wave 6), the pre-geometry Wave-2 base re-measured on the honest
`W1-P-N04` + `W1-S3-04` instrument (`1b5dff1`, `wf-7/W2-B16/w1-s3-04-verify.txt`: no bot double-plunging of auto-feeds, 1-to-1
ball-bound switch attribution, left-only Reserve gate), and today's Wave 2 tip (`pipeline/dec12-wave-2`, `npm run balance:targets`
after `W1-S3-01` + `W1-S3-02` + `W2-B18-hotfix` + `W2-B19-hotfix`: Vapors `(91, 780)` kicking toward `x=214` at `1210` mm/s,
collinear `bhSuperior`/`bhHale` `BANK_PTS` `[141.5, 703]..[204, 685]`, visible `bankShedL` blade, 14.5° `orbitGuide`, and
Arlington `['reserve', 'orbit']`, `wf-7/W2-B19-hotfix/balance-targets.log`). Seed 1; **worse** marks a line whose Wave 2 tip
reading moved further from its target than the `1b5dff1` base-on-new-instrument reading.

| # | Line | Target | Pre-Wave-2 (`7aba2fb`, old instrument) | Base geom on new instrument (`1b5dff1`) | Today (Wave 2 tip, `pipeline/dec12-wave-2`) | Decision |
|---|---|---|---|---|---|---|
| 1 | Mode wins, Standard skill 0.8 (30 games) | each mode won in 25% of its starts | soak 1/12, raid 3/18 missed (derby 10/15, tower 4/16, tub 6/17, coaster 11/14): 2 missed | soak 1/11 (9%), raid 2/13 (15%), tower 0/12 (0%) missed (derby 9/10, tub 5/12, coaster 5/14): 3 missed | raid 0/8 (0%), tower 0/4 (0%), tub 1/12 (8%) missed (soak 3/10, derby 6/12, coaster 5/8): 3 missed; raid & tub **worse** (tub met at `1b5dff1`), soak fixed | OQ-WF6-R2-04 |
| 2 | Mode wins, Standard skill 0.95 (100 games) | each mode won in 25% of its starts | soak 14/85, raid 15/93 missed (derby 57/89, tower 44/107, tub 33/85, coaster 55/62): 2 missed | tower 6/147 (4%) missed (soak 53/171, derby 95/124, raid 41/149, tub 45/134, coaster 56/138): 1 missed | raid 20/90 (22%), tower 12/69 (17%) missed (soak 55/116, derby 55/83, tub 34/80, coaster 54/69): 2 missed; raid **worse** (met at `1b5dff1`), tub fixed & tower 4× higher | OQ-WF6-R2-04 |
| 3 | The 8-of-8 Super, skill 0.95 | a Super Jackpot in 20% of Grand Soaks | 1 of 130 (1%) | 0 of 64 (0%) | 4 of 148 (3%) | OQ-WF6-R2-05 |
| 4 | Valley of the Vapors, skill 0.95 | played in 10% of games | 21%: **met** | 40%: **met** | 19% (ladder 30%): **met** | OQ-WF6-R2-01 (ruling 71) |
| 5 | Reserve Street in play, skill 0.95 | an aimed left-cradle shot made 25% of the time (W6-P-N02, W1-S3-04 left-only) | 13 of 72 (18%) | 28 of 71 (39%): **met** | 20 of 86 (23%; historical 29/86 = 34%, raw Expert 0.95 9/22 = 41%): **worse** | OQ-WF6-R2-05 |
| 6 | Lock window, roll | 0.06 on either flipper | 0.02 | 0.06 (`W1-S1-09`): **met** | 0.06 (`roll R [0.27,0.33]`): **met** | OQ-WF6-R2-05 (ruling 79) |
| 7 | Lock window, cradle | 0.06 on either flipper | 0.03 | 0.06 (`W1-S1-09`): **met** | 0.06 (`cradle L [0.38,0.44]`): **met** | OQ-WF6-R2-05 (ruling 79) |
| 8 | Superior window | 0.03 on a roll or cradle feed | none | none (0.00) | 0.08 (`roll R [0.44,0.52]`): **met** | OQ-WF6-R2-05 |
| 9 | Hale window | 0.03 | 0.01 | 0.01 (`cradle R [0.11,0.12]`) | 0.03 (`roll R [0.40,0.43]`): **met** | OQ-WF6-R2-05 |
| 10 | Ozark window | 0.03 | none | 0.02 (`cradle L [0.11,0.13]`) | 0.06 (`roll L [0.37,0.43]`): **met** | OQ-WF6-R2-05 |
| 11 | Lamar window | 0.03 | 0.02 | 0.02 (`cradle L [0.35,0.37]`) | 0.04 (`roll L [0.55,0.59]`): **met** | OQ-WF6-R2-05 |
| 12 | Side drains, raw Expert skill 0.95 (100 games; W6-S3-06) | under 35% of drains (left:right reported, not gated) | 37% (outL 130 : outR 45) | 46% (outL 441 : outR 150, 2.94:1) | 32% (outL 165 : outR 102, 1.62:1, 0 saves/kickbacks): **met** | OQ-WF6-R3-03 |
| 13 | Ball time, Standard skill 0.8 (30 games) | an average ball of 35 to 90 s | 110.3 s | 120.4 s | 74.5 s: **met** | OQ-WF6-R3-04 (ruling 88) |
| 14 | Side drains, raw Expert skill 0.8 (100 games) | under 35% of drains | 42% (outL 120 : outR 41) | 50% (outL 214 : outR 69, 3.10:1) | 33% (outL 96 : outR 49, 1.96:1, 0 saves/kickbacks): **met** | OQ-WF6-R3-04 (ruling 88) |
| 15 | Throttled phone, the quality governor (`tests/council-w1-a1` S6-07): Low at the throttle that forced its step down (8x here), the median of three settled 3 s windows | 45 fps (and a fifth over the frame rate that forced the step, or the 2D table) | 48.9 fps (three runs alone, medians 48.9 / 52.1 / 48.8): met on desktop GPU | not re-measured on real GPU (cloud `HS_GPU=0` SwiftShader) | real-GPU / real-phone check owed (`CD-WF6-11`, `ci-skip.json`) | OQ-WF6-R3-06 (ruling 93) |
| 16 | 150-game campaign game-length spread (`tests/campaign.test.mjs`, skill 0.9, `--slow`): median, p90, longest, and games over 30 minutes | every game ends under 30 minutes (1,800 s, the pre-`3ea181e` cap) with 0 stalls and 0 exceptions | 150 games, 1,610 sim minutes: median 558 s, p90 1,171 s, longest 1,944 s, 1 over 30 minutes, 0 stalls, 0 exceptions | pre-geometry slow soak (`7aba2fb` baseline carried) | re-measured in idle slow suite (`after-followup` clerk check, `CD-WF6-25`) | OQ-WF6-R3-04 (ruling 99) |

Of the 14 `balance.mjs` owner-tracked lines (lines 1–14), **10 are now met** on the Wave 2 tip (Valley 19% / ladder 30%, Lock roll/cradle 0.06/0.06, all 4 previously-failing Bathhouse Row windows Superior 0.08 / Hale 0.03 / Ozark 0.06 / Lamar 0.04, raw Expert side drains 33% at 0.8 and 32% at 0.95 with 0 saves/kickbacks, and Standard 0.8 ball time 74.5 s), leaving 7 individual misses across 4 owner-tracked rows (lines 1–2 `raid`/`tower`/`tub` mode win rates, line 3 `Super 3%`, and line 5 `Reserve L 23%`, all still visibly reported and never loosened). Live `vapors cradle R` in-play make rate rose to 77% (53/69) on Standard 0.8 and 84% (491/585) on Standard 0.95. **Ruling 40 pacing flag:** Standard skill 0.95 avg ball time dropped from `161.2 s` (`161.8 s` ladder) on `beb9da8` to **`143.4 s`** (`136.0 s` ladder, 0 games hitting the 60-minute cap), still above the `90 s` owner flag for expert-tier play.
Line 12 is owner-tracked on its own gate only: side drains stay strict on every other run.
Lines 13 and 14 (OQ-WF6-R3-04, "Track both for later") went red when the honest bot of W6-S3-09 (`9eea8d1`) re-measured the
table; both now pass cleanly after `W1-S3-02` + `W2-B18-hotfix` + `W2-B19-hotfix`. Each stays listed on `OWNER_TRACKED` (pinned by `tests/pipeline-w5-b01`)
while ball time is held on no other gate run and side drains stay strict on both Standard runs.
Line 15 (OQ-WF6-R3-06, STANDARDS ruling 93) is a frame-rate line, not a balance gate, so it is not on `OWNER_TRACKED` (which `tests/pipeline-w5-b01`
pins) and `npm run balance:targets` does not print it. S6-07 measures it on every run and logs it as `owner-tracked (OQ-WF6-R3-06)` against the
45 fps floor, which is not lowered; a reading under 45 fps does not fail the test. The test still fails when the governor does not step
down, does not settle at Low (or fall to the 2D table), takes no measurement, or Low draws less than a fifth over the frame rate that forced
the step. The owner judges it on a real iPhone and iPad (CD-WF6-11, `?debug=physics`).
The window lines (6 to 11) are static shot-map windows; the bot does not read them. Each shot's in-play made rate beside
its window is in every balance report (W6-S3-09, W1-S3-04).
Line 16 (`OQ-WF6-R3-04`, `STANDARDS` ruling 99, `W6-S6-04`) is a slow-soak campaign pacing line rather than a `balance.mjs`
gate, so it is not on `OWNER_TRACKED` (which `tests/pipeline-w5-b01` pins) and `npm run balance:targets` does not print it.
`3ea181e` replaced the 30-minute game-length failure cap in `tests/campaign.test.mjs` with a 120 s no-score-change stall
detector (`STALL_S`) and a 60-minute hang cap (`CAP_S`), while logging the full spread (`median`, `p90`, `longest`,
`over 30 minutes`) on every run.

The remaining mode-win misses (`raid`, `tower`, `tub`), 8-of-8 `Super` rate, and `Reserve L` 23% remain transparently tracked for any future WF-1
throughput tuning (`OQ-WF6-R2-04`, `OQ-WF6-R2-05`). The release report and the release PR name every line.

## The interim Raid and Soak rule (W6-S3-02)
Interim until the WF-1 geometry move lifts every house over 0.03 (owner decision OQ-WF6-R3-02, STANDARDS ruling 87). Before
Wave 2 `W1-S3-01`, four houses sat under the 0.03 aim floor, so the Raid drew its three lit targets weighted by each house's
widest aim window over the floor (`ROW_AIM` in `table-spa-city.js`, capped at 1) and Bathhouse Soak stepped past a pair with no
house at the floor. Wave 2 `W1-S3-01` (and `W2-B19-hotfix`) lifted all eight houses to `>= 0.03` (Superior 0.08, Hale 0.03, Maurice 0.03, Fordyce 0.03,
Quapaw 0.03, Ozark 0.06, Buckstaff 0.04, Lamar 0.04), so every weight in `ROW_WEIGHT` is now `1` (uniform 37.5% Raid draw) and no
Bathhouse Soak pair is skipped (`[0, 1]` Superior + Hale starts first). The Raid stays on the Row (CD-WF1-02); `tests/pipeline-w6-b04`
holds `ROW_AIM` to `tools/shot-map.mjs --aim`, the uniform draw odds, all seven Soak pairs, the Round 1+ shift and these notes.
The mode-win lines stay owner-tracked (OQ-WF6-R2-04).

## The balance bot and its instrument (W6-S3-09)
`tools/balance.mjs` reads every balance gate off the autoplay bot (`src/js/sim/bot.js`), so the bot must aim the way the
static shot windows (`node tools/shot-map.mjs --aim`) were measured: a ball rolling slowly down the bat from rest. It aims only
at a ball rolling on its bat's face under 400 mm/s (`AIM_SPEED`), from a roll or from a cradle the ball had settled in, and a
flipper leaves a ball on the other flipper's half alone. Every run prints each aimed shot's in-play made rate beside its
window and the rate that window predicts for the bot's aim, and flags a shot made under half of that (reported and
explained, not gated; wf-6 CONTRACT section 5 gate 7). `node tools/balance.mjs --makes` drives every position of every
roll and cradle window on the real rules and checks that the make rule (the shot's own sound, saucer or bathhouse flash
within 1.6 s of the flip) hears it; `tests/pipeline-w6-b01` holds all of this.

## Release evidence (CD-WF6-25)
Under owner decision `OQ-WF6-03`, closed door `CD-WF6-25`, and `STANDARDS` ruling 100, the "automatically verified" bar for
publishing a release requires:
- **One full fast idle suite** (`npm test`) and **one full slow idle suite** (`npm test -- --slow`), both run through
  `_game_pipeline/tools/test_queue.py` on an idle machine, both finishing with **`EXIT_CODE=0` at the exact release SHA**.
- **No stitched evidence:** single-test reruns, `retest-alone` passes, parent-commit suites, or post-run test rewrites are
  recorded as flake evidence only and never substitute for a green full fast and slow run at the release SHA.
- **Who produces it:** the orchestrator's idle clerk checks (`_game_pipeline/tools/wave_clerk_checks.py`) produce the full
  fast and slow idle runs on the final wave tip. Individual implementer batches run targeted tests only and do not claim
  that release-gate run.

## Human checks owed before release
The suite cannot judge these; the owner does them by hand (wf-6 CONTRACT section 9):
- Shoot the orbit and a ramp from a fast cradle (a ball caught at speed and let go at once): the bot's in-play rates for
  these differ most from their static windows (W6-S3-09).
- On a real phone (CD-WF6-11): open the game with `?debug=physics`, play a few balls, and note the frame rate and the
  quality tier the corner shows (a real GPU number; the suite's phones are a desktop GPU with phone emulation). The
  throttled-phone test (council-w1-a1 S6-07) holds the Low tier to 45 fps at the CPU load that forced it, or the flat
  table (W6-S6-03).
- Play Expert games and watch the left outlane: side drains on raw Expert at skill 0.95 are an owner-tracked line
  (OQ-WF6-R3-03); a run of left-sling hits is the commonest way in.

## Suite coverage
Generated from `tests/` by `node tools/report-stats.mjs --write` and checked by `npm run verify` (`node tools/report-stats.mjs --check`); see `tests/INDEX.md` for the full feature-to-file index.

<!-- report-stats:coverage:start -->
- **Test files (`tests/INDEX.md`):** 161 `tests/*.test.mjs` files (159 in the default suite + 2 opt-in: `gates.test.mjs`, `review.test.mjs`; 4 files with `--slow` tests: `campaign.test.mjs`, `m1.test.mjs`, `pipeline-w2-b13.test.mjs`, `pipeline-w6-b01.test.mjs`).
- **Gamepad input (mocked `navigator.getGamepads`):** 8 files — `council-w3-b.test.mjs`, `dec12-w3-b02.test.mjs`, `dec12-w3-b03.test.mjs`, `pipeline-w3-b03.test.mjs`, `pipeline-w3-b04.test.mjs`, `pipeline-w3-b05.test.mjs`, `pipeline-w3-b06.test.mjs`, `pipeline-w4-b14.test.mjs` (menu steering, stick nudge, Initials Entry, Help tabs/scroll, same-frame zero-lag flip, dual-rumble haptics, UI audio).
- **Phone landscape in play:** 21 files — `android-edge.test.mjs`, `council-w1-c.test.mjs`, `council-w3-d.test.mjs`, `dec12-w2-b03.test.mjs`, `dec12-w2-b05.test.mjs`, `dec12-w2-b10.test.mjs`, `dec12-w2-b11.test.mjs`, `dec12-w2-b12.test.mjs`, `dec12-w2-b13.test.mjs`, `dec12-w2-b15.test.mjs`, `dec12-w2-b17.test.mjs`, `dec12-w3-b06.test.mjs`, `dec12-w3-b08.test.mjs`, `pipeline-w2-b01.test.mjs`, `pipeline-w2-b02.test.mjs`, `pipeline-w2-b13.test.mjs`, `pipeline-w2-b15.test.mjs`, `pipeline-w3-b10.test.mjs`, `pipeline-w6-b05.test.mjs`, `pipeline-w6-b06.test.mjs`, `serve-clearance.test.mjs` (cabinet aspect, touch flips/nudges, Title, arch banner).
- **Cross-tab storage & save integrity:** `dec12-w2-b12.test.mjs`, `pipeline-w4-b21.test.mjs`, `pipeline-w4-b27.test.mjs` (synthetic `StorageEvent`, read-merge-write, mid-visit `v > 1` guard, `QuotaExceededError`).
- **Cross-engine boot & play (`npm run test:engines`):** `engines.test.mjs` (Playwright Firefox and WebKit, plus Chromium in the default suite).
<!-- report-stats:coverage:end -->

## Not covered by any test
`tests/engines.test.mjs` boots and plays the game in Playwright's Firefox and WebKit (`npm run test:engines`; the `engines` CI
job): boot, title, a new game, plunge, flip, pause and resume, the audio unlock and a `file://` boot. Playwright's WebKit on
Windows has no Web Audio, so there it checks the game stays silent without an error; it is not iOS Safari, and the owner's
real-iPhone check stays the release gate (CD-WF6-11).

Areas the suite does not exercise: physical USB/Bluetooth gamepad hardware (the 6 gamepad test files mock
`navigator.getGamepads`), two simultaneous real browser tabs racing on `hsg-pinball:scores` (settings/stats cross-tab
`StorageEvent` handling and read-merge-write are exercised in `tests/pipeline-w4-b21.test.mjs`), typed-storage corruption
beyond the settings and scores shapes checked in `tests/council-w1-a1.test.mjs`, real (not synthetic) OS window blur,
real game-over timing (the 2.6 s delay is 50 ms under `__TEST__`), and real-iPhone/iPad Safari touch, audio interruption
and Low-tier frame rate (CD-WF6-11, OQ-WF6-R3-06).

`npm run sim` runs the headless containment fuzz (`tools/flow.mjs`) and the balance run (`tools/balance.mjs`).
The throttled-phone test (AC31) turns the quality governor on with `window.__GOVERNOR__`, because the governor is
off under `__TEST__` and a player always has it.
