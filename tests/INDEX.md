# Spa City Pinball — Test Index by Feature

Maps every feature area to the test files in `tests/` that guard it, so finding tests for a change does not require grepping 125 wave- and batch-named files (`W6-S6-06`).

Run a single file or pattern (always pass `--gpu` for real WebGL):
```bash
npm test -- --gpu --file <part-of-filename>
npm test -- --gpu --only "<part-of-test-name>"
npm test -- --gpu --file campaign --slow
```

Helper files (not test suites):
- `tests/ci-skip.json` — hardware-governor / CPU-throttle tests skipped on shared GitHub runners (CD-WF6-03)
- `tests/governor-load.mjs` — shared CPU-throttle driver for `m5` AC31 and `council-w1-a1` S6-07

---

## Quality governor, performance & tiers
- `tests/m5.test.mjs` — PRD AC31–AC33: size budgets, three.js export tree-shaking, boot time, frame cost, frame spikes, AC31 throttled phone CPU, quality tier switching
- `tests/council-w1-a1.test.mjs` — S6-07 throttled phone governor (owner-tracked Low@8x, OQ-WF6-R3-06)
- `tests/council-w3-c.test.mjs` — S6-08 quality governor step-down and climb-back unit rules
- `tests/council-w3-followup.test.mjs` — S6-08 governor climb-back in Node and desktop page
- `tests/pipeline-w7-b03.test.mjs` — W6-S6-01 vsync-proof mean-interval step-up, measured-cost headroom, persisted `tierCap` give-up

## WebGL context loss, GPU lifecycle & lazy loading
- `tests/council-w2-f.test.mjs` — S1-28 cold-start loading card, flat-first boot, background 3D upgrade
- `tests/pipeline-w2-b04.test.mjs` — W3-P-N01 / W6-S6-02 single 3D table, context loss & mid-build restore, W3-S5-02 tier-switch buffer & label hygiene, W3-P-N03 art rebuild, W3-S5-01 toy rigging
- `tests/pipeline-w2-b05.test.mjs` — W3-S5-03 flat-table zero-3D download, lazy pack loading, pack-models/check-build/verify/CI guards
- `tests/pipeline-w4-b10.test.mjs` — W3-S4-04 post-boot model/art memory release and reload on context restore
- `tests/pipeline-w6-b01.test.mjs` — W6-S6-05 (`--slow`) long-session GPU/heap leak soak, `?debug=physics` fps/tier readout

## Saves, storage, High Scores, Daily & Records
- `tests/m2.test.mjs` — AC26 settings persistence, AC34 storage-blocked fallback
- `tests/council-w1-a1.test.mjs` — corrupted settings/scores repair, newer-version save protection (CD-WF0-01)
- `tests/council-w1-a2.test.mjs` — S1-29 in-progress Continue resume across reload
- `tests/council-w2-d.test.mjs` — S3-01 Records, Goals, career Ranks, Daily Table
- `tests/council-w3-a.test.mjs` — S1-07/S2-29/S6-05 save lifecycle, resume cleanup and robustness
- `tests/council-w3-b.test.mjs` — S1-03 key-rebind save sanitization, S5-11/S6-09 lifecycle guards
- `tests/council-w4-a.test.mjs` — C4-01/S3-16/S5-17 save and lifecycle edge cases
- `tests/pipeline-w2-b11.test.mjs` — W1-P-N05 / OQ-WF1-01 High Scores and TO BEAT partitioned by difficulty (Easy/Standard/Expert) and 3/5 balls
- `tests/pipeline-w3-b01.test.mjs` — W5-S1-01 Daily Play again, W5-P-N02 Continue metadata, W5-S1-02 confirm guard over Continue
- `tests/pipeline-w3-b02.test.mjs` — W5-S3-05 `ambienceVol` save persistence and grouped Settings
- `tests/pipeline-w3-b19.test.mjs` — W6-S2-02 mid-game Records tally merge
- `tests/pipeline-w4-b17.test.mjs` — W5-S1-05 resume-snapshot Records merge, Game Over ruleset badge and proximity
- `tests/pipeline-w4-b20.test.mjs` — W6-P-N03 stale Daily resume expiry, past-day streak guard
- `tests/pipeline-w4-b21.test.mjs` — W6-S6-02 cross-tab `storage` listener, live `looksNewer()` guard (CD-WF0-01), read-merge-write, `QuotaExceededError` notice
- `tests/pipeline-w4-b22.test.mjs` — W6-S2-04 focusable played Daily calendar buttons in Records
- `tests/pipeline-w6-b02.test.mjs` — W6-S6-04 pending High Score entry across reload, W6-P-N02 post-midnight Daily recording, W6-S2-04 best-game record

## Audio, music, ambience & audio lifecycle
- `tests/m4.test.mjs` — AC25 WebAudio synthesis cues
- `tests/council-w1-a2.test.mjs` — S6-21 pause/hidden-tab AudioContext suspend/resume, stalled music timer
- `tests/council-w2-a.test.mjs` — S5-03 music pieces and S5-25 ambience beds mix ceilings (OfflineAudioContext)
- `tests/council-w2-b.test.mjs` — S5-02 stereo panning, S5-04 ball-roll foley, S5-05 silent-event cues
- `tests/council-w3-e.test.mjs` — CL-01 full-volume limiter ceiling, S1-09 haptics, S1-20/S5-14/S5-20 sound cues and levels
- `tests/council-w4-a.test.mjs` — S5-18 ball-save slow-motion low-pass dip, S5-19 back cue
- `tests/council-w4-b.test.mjs` — S5-15/S5-16/S5-29 sound polish and rate-limit edge cases
- `tests/council-w4-followup.test.mjs` — S5-29 first cue of a rate-limited sound never dropped
- `tests/council-w4b-a.test.mjs` — K-03 bonus multiplier sound cue
- `tests/pipeline-w3-b07.test.mjs` — W4-S4-02 reverb EQ routing, W4-S4-01 tilted noBonus cue, W4-P-N03/N04 sonic engineering
- `tests/pipeline-w3-b08.test.mjs` — W4-S4-03 Valley escalating ladder, Arlington/Grand Soak/wrongSide/ballSearch/boilCool cues & ducking
- `tests/pipeline-w3-b14.test.mjs` — W6-S5-05 Y-depth attenuation, pitch/gain jitter, `laneTick`, roll pan, ruling 50 `ballSearch`
- `tests/pipeline-w3-b18.test.mjs` — W6-S1-03 per-mode `MODE_SCORES` and soak ambience
- `tests/pipeline-w3-b22.test.mjs` — W4-S5-02 Arlington vs Grand Soak timbre contrast, Boil floor, tight multiball crossfades, Raid club murmur
- `tests/pipeline-w4-b13.test.mjs` — W4-S4-06 thermal-chime Reserve St cue, anti-repetition jitter
- `tests/pipeline-w4-b14.test.mjs` — W4-S4-09 Derby crowd & surge, W4-S5-01 UI audio family, W4-S5-03 harmonic lock, W4-S5-04 music polish
- `tests/pipeline-w4-b15.test.mjs` — W4-S4-12 plunger-cancel soft relax click
- `tests/pipeline-w4-b16.test.mjs` — Ruling 62(b) audio rate-limit timestamp reset on `unlock()`
- `tests/pipeline-w4-b21.test.mjs` — W6-P-N04 audiokit `dead[]` cleanup sweep when Music & Ambience stop
- `tests/pipeline-w5-b01.test.mjs` — W6-S6-04 Valley mix gate (< 0.75 across all strike orders, ruling 81/91b), W6-S1-01 order-independent click-free contact ride
- `tests/pipeline-w6-b01.test.mjs` — Ruling 86 `audioList().cues` completeness
- `tests/pipeline-w6-b06.test.mjs` — W6-S5-02 Tier-2 mode-start cue, W6-S6-10 wizard/achieve ceilings
- `tests/pipeline-w7-b01.test.mjs` — W6-S5-04 ordered Tier-1 award ladder (`valleyCollect`/`valleySuperCollect`), CD-WF6-22
- `tests/dec12-w3-b07.test.mjs` — W4-S5-01 opening-bar destination mix state (`ENTRY_INTENSITY`/`sceneMix`), Arlington/Valley Bar 0 kit & lift, calm Title/Results across 40+ frames & hosted share close, offline `cueRender` entry state

## Inserts, lamps, light shows & contrast
- `tests/m3.test.mjs` — AC23 lamp brightness at GPU upload, AC24 light shows
- `tests/m4.test.mjs` — AC29 strobe limit (<= 3 Hz)
- `tests/pipeline-w1-b01.test.mjs` — W4-P-N05 callout border pulse <= 2.5 Hz, reduced-motion steady inserts
- `tests/pipeline-w2-b01.test.mjs` — W2-P-N05 ambient light-show restraint, W2-S2-10 bathhouse facade windows, breathing last-two houses, Arlington lock lantern
- `tests/pipeline-w2-b13.test.mjs` — W2-P-N01 Low-tier lamp headroom, W2-S1-01 idle shot-arrow 0.12 restraint
- `tests/spring-impact.test.mjs` — W4-S3-02 muted pop bumper collisions in every tier, still geometry, repeated strikes, motion toggles, impulses and points
- `tests/pipeline-w3-b09.test.mjs` — W4-S3-04 dirty-checked lamp/halo/rim GPU uploads, W4-S3-02 snap-out/deceleration curves
- `tests/pipeline-w4-b12.test.mjs` — W4-S3-05 `LIT_RIM` steady NormalBlending dark separation keyline
- `tests/pipeline-w6-b03.test.mjs` — W6-S2-05 every shot a mode credits is lit
- `tests/pipeline-w6-b04.test.mjs` — W6-S4-01 wanted Row blink trough >= 0.55, rest pad + gold under-ring, >= 3:1 wanted contrast & >= 1.5:1 unlit contrast across both 3D and flat 2D (W6-S4-05, W3-S2-06)
- `tests/pipeline-w6-b05.test.mjs` — W6-S4-04 flat-table insert contrast across 20 blink phases
- `tests/pipeline-w6-post.test.mjs` — H3 (OQ-WF6-R3-05) unlit Bathhouse Row insert plastics, jewel bezel, zero unhit bloom

## Physics, containment, lanes & shot geometry
- `tests/m1.test.mjs` — PRD AC1–AC7: 4,000-drop containment fuzz, tunnelling at 6.5 m/s, shot coverage, cradle, determinism, sub-tick flips, plunge/skill shot
- `tests/campaign.test.mjs` — three-ball physics fuzz (600 runs)
- `tests/council-w1-a1.test.mjs` — S1-01 plunger launch always clears shooter lane (CD-WF0-06)
- `tests/council-w3-d.test.mjs` — S1-04 skill-shot launch bands (A-P-S order, CD-WF1-04)
- `tests/pipeline-w1-b06.test.mjs` — W1-RF-01 bumper cooldown on world (not shared table), deterministic replay, 1.5 s auto-relaunch
- `tests/pipeline-w2-b08.test.mjs` — W1-S2-03 WF-1 shot-window floors (ramp, Reserve, houses, orbit/Vapors keep list)
- `tests/pipeline-w4-b22.test.mjs` — W6-S2-04 off-SDTM Arlington saucer kickout
- `tests/pipeline-w4-b28.test.mjs` — W2-S3-05 split apron recessed drain trough and linear Mountain Tower ramp taper
- `tests/pipeline-w5-b02.test.mjs` — W6-S3-01 orbit guide returns into left inlane, W6-S3-06 skill-shot mark lane accuracy

## Rules, modes, multiballs & Valley climax
- `tests/m2.test.mjs` — AC8–AC10 ball lifecycle, skill shot, S-P-A lanes, AC16–AC19 tilt, ball search, extra ball, match
- `tests/m3.test.mjs` — AC11–AC15 Thermal Springs boil, Bathhouse Row, Mountain Tower/lock, six modes, multiballs, Valley wizard
- `tests/campaign.test.mjs` — 20,000-event rules shadow-model state fuzz, edge cases (tilt in multiball, drain during intro, lock during multiball)
- `tests/council-w1-b.test.mjs` — S1-15 Tub Race wrong-side feedback
- `tests/council-w3-c.test.mjs` — S3-09 win-gated wizard/extra ball (CD-WF1-03), S1-18/S1-27/CL-02 rotating ladder (CD-WF0-07)
- `tests/council-w3-d.test.mjs` — S1-19 tilt warnings & decay, S3-10/S3-13 mode and scoring rules
- `tests/council-w4b-a.test.mjs` — K-04 tilt decay docs
- `tests/pipeline-w1-b02.test.mjs` — W5-S3-01 manual plunger vs table-fed auto-launch ownership
- `tests/pipeline-w1-b04.test.mjs` — W6-P-N01 end-of-ball and tilt cancel queued multiball feeds/timers
- `tests/pipeline-w2-b07.test.mjs` — W1-P-N01 Valley 62 s cooldown & single-ball invariant, W1-S2-01 progressive bankable locks, W1-P-N02 Expert no-save rule, W1-P-N04 core loop
- `tests/pipeline-w2-b08.test.mjs` — W1-S2-02 mode + multiball stacking, Valley pauses running mode
- `tests/pipeline-w2-b09.test.mjs` — W1-P-N03 Raid hurry-up clock floor, W1-S2-06 sequential Soak, W1-S3-03 outlane kickbacks/guard
- `tests/pipeline-w2-b10.test.mjs` — W1-S4-07 multiball recovery window, timed mode near-miss bonus, partial progress carryover
- `tests/pipeline-w2-b12.test.mjs` — W1-S5-02 Valley all-shots lock & 6-shot Vapors collect, W1-S5-01 Raid `CLUB LEAD FOUND` (CD-WF1-02)
- `tests/pipeline-w2-b20.test.mjs` — W1-S4-01 reachable 143 F 2x Boil synergy web, W1-S4-04 Valley recombination & Rounds 1–4 remixes
- `tests/pipeline-w2-b22.test.mjs` — W2-B22 hotfix: ended multiball/restart drops queued feeds
- `tests/pipeline-w2-b23.test.mjs` — OQ-WF7-W2-01 Lock 1 lit at game start and after Arlington Multiball
- `tests/pipeline-w3-b12.test.mjs` — W6-P-N02 Wizard-ball mode bonus preservation, W6-S3-02 earned `f.mysteryLit` & stackable `f.ebsLit`
- `tests/pipeline-w3-b13.test.mjs` — W6-S3-04 mode clock pauses on ramps and in saucers
- `tests/pipeline-w4-b02.test.mjs` — W1-S2-05 Ramp->Vapors/Lock combos, W1-S4-06 Fifth Season overflow
- `tests/pipeline-w4-b20.test.mjs` — W6-P-N03 Arlington Lock 1/2 replacement ball save
- `tests/pipeline-w6-b04.test.mjs` — W6-S3-02 (OQ-WF6-R3-02) interim Raid aim weighting and Soak pair step-past
- `tests/pipeline-w7-b02.test.mjs` — W6-P-N02 Valley drain forfeits pot with `UNCOLLECTED n`, W6-P-N03 tilted Valley earns no wizard credit while resetting ladder (CD-WF6-26)

## Balance, autoplay bot & owner-tracked gates
- `tests/council-w2-c.test.mjs` — S3-03 balance scripts, bot target reading, Standard/Easy/Expert tuning & escalation
- `tests/pipeline-w2-b22.test.mjs` — W2-B22 bot target priority between modes
- `tests/pipeline-w5-b01.test.mjs` — W6-P-N01 `SHOT_SOUND` make hearing, W6-S6-04 balance gates, pinned `OWNER_TRACKED` list (ruling 79)
- `tests/pipeline-w6-b01.test.mjs` — W6-S3-09 (CD-WF6-15) honest bot aim (< `AIM_SPEED`, own half only), make-rule trace validation, per-shot in-play vs window table

## 3D table, toys, models, lighting & materials
- `tests/m3.test.mjs` — AC22 3D render captures
- `tests/council-w2-e.test.mjs` — S1-11 ball highlight, S4-11 lettering, S4-02 mode art
- `tests/council-w3-f.test.mjs` — S4-10 Arlington scale and glowing windows
- `tests/pipeline-w2-b02.test.mjs` — W2-S3-01 wire brackets, W2-S3-03 lane/saucer hardware, W2-P-N04 ramp posts & clearance
- `tests/pipeline-w2-b03.test.mjs` — W2-S3-02 inner guide flanges & Arlington footprint, W2-S5-09 Mountain Tower crown & ramp/lock framing
- `tests/pipeline-w2-b06.test.mjs` — W3-S4-02 art pack pruning, W3-S4-01 low-poly Row & quantized models, W3-S4-03 canvas/material/CubeCamera budgets
- `tests/pipeline-w2-b12.test.mjs` — W1-S1-11 palm-free Valley art (CD-WF1-07)
- `tests/pipeline-w2-b13.test.mjs` — W2-P-N01 Low-tier brushed metals, W2-S1-02 framed mode-art medallion reveal
- `tests/pipeline-w2-b16.test.mjs` — W2-P-N03 square cover-crop & multiball art lookup, W2-S5-07 night grading, W2-S2-01 canted Vapors neon marquee
- `tests/pipeline-w2-b17.test.mjs` — W3-S4-09 plunger strike plate & outlane brass kickers, W3-S3-01 native bathhouse height & stone curb
- `tests/pipeline-w2-b18.test.mjs` — W3-S3-02 landmark micro-environments (Tower rock plinth, Arlington terrace, bumper tufa collars, Reserve fountain, Central curb/grate)
- `tests/pipeline-w2-b19.test.mjs` — W3-S2-03 contact shadows & vertex AO, W3-S2-01 wire-ramp ball shadow, W3-S2-02 bloom & Thermal Springs heat glow
- `tests/pipeline-w2-b21.test.mjs` — W3-S1-01 flipper crimson rubber & Rokkitt decal, W3-S1-02 open-bridge spinner clearance
- `tests/pipeline-w2-b23.test.mjs` — OQ-WF7-W2-02 Vapors shifted 15 mm behind scoop, stone wedge clear of lane blades (CD-WF3-07)
- `tests/pipeline-w3-b15.test.mjs` — W6-S5-07 articulated standup recoil, slingshot flex, spinner settle, plunger & saucer animations
- `tests/pipeline-w3-b16.test.mjs` — W4-S1-01 bumper skirt & lane gate springs, W4-S1-02 wire-exit ball hop, W4-S1-03 eased name flash/fades/Derby horses
- `tests/pipeline-w3-b21.test.mjs` — W6-S6-04 `pack-models` physics-vs-mesh guards, W6-S6-03 pruned three.js 3D build
- `tests/pipeline-w4-b03.test.mjs` — W2-S1-11 tight dark ball contact collar, W2-S1-04 plated landmark labels
- `tests/pipeline-w4-b04.test.mjs` — W2-S2-04 gilded apron scrollwork & Rokkitt decals, W2-S5-08 portrait title crop
- `tests/pipeline-w4-b06.test.mjs` — W3-S2-05 centralized `LIGHTING_SPEC` & dead material removal (CD-WF3-06)
- `tests/pipeline-w4-b07.test.mjs` — W3-S1-05 plunger brass collar, equalized multiball rims
- `tests/exposed-return.test.mjs` — W1-S3-11 exposed return selection, stable ties, paired arc contrast and equal rim brightness
- `tests/pipeline-w4-b08.test.mjs` — W3-S3-16 declarative `TOY_FINISH` and toys.py native finishes
- `tests/pipeline-w4-b09.test.mjs` — W3-S3-03 walnut cabinet wood grain, apron scuffs, shooter-lane groove, W3-S3-05 PROMPTS.md sync (CD-WF2-01)
- `tests/pipeline-w4-b23.test.mjs` — W6-S4-05 `paintLabels()` letterSpacing fix clearing MOUNTAIN TOWER from 5X
- `tests/pipeline-w4-b29.test.mjs` — W2-S3-13 painted tufa spring path, W2-S5-04 backglass panel halo (CD-WF2-01)
- `tests/pipeline-w6-b05.test.mjs` — W6-S1-05 bumper heat ramp mid-stop fix (CD-WF6-08), W6-S4-03 bathhouse name tags >= 9 px
- `tests/pipeline-w7-b01.test.mjs` — W6-S4-02 Valley climax lighting & arrow gain (CD-WF6-09, CD-WF6-18)
- `tests/pipeline-w7-b02.test.mjs` — W6-S4-01 live bathhouse name tags & hit flash clear of Central Ave orbit lane, feature labels and balls

## Flat 2D fallback & canvas budgets
- `tests/pipeline-w2-b06.test.mjs` — CD-WF3-03 painting/lettering canvas count & <= 20 MB budget
- `tests/pipeline-w2-b14.test.mjs` — W2-S1-05 flat 2D visual hierarchy parity
- `tests/pipeline-w3-b23.test.mjs` — Ruling 52 font-ready lettering repaints into existing canvas (CD-WF3-03)
- `tests/pipeline-w4-b07.test.mjs` — W3-S1-03 flat 2D top-down landmark markers
- `tests/pipeline-w4-b15.test.mjs` — W4-S2-05 flat 2D directional recoil shake & kinetic parity
- `tests/pipeline-w7-b03.test.mjs` — W6-S6-03 offscreen `willReadFrequently` band canvas (zero Canvas2D readback warning)
- `tests/dec12-w2-b11.test.mjs` — W2-S2-02 flat Tower ramp tapered mouth bevels/flap/lip, height-tapered wire underside, drop collars, pivoted gate (`gateOpen`) & crossing ball precedence

## Input: keyboard, touch, mouse & gamepad
- `tests/m2.test.mjs` — AC28 keyboard & touch input
- `tests/input.test.mjs` — C6–C10 Windows dual-Shift, stalled-frame press/release ordering, keys behind pause menu, flip latency, quick plunger tap
- `tests/full-header.test.mjs` — W1-S1-03 full points, ball, run badge, tilt and mode identities across guarded and compact headers
- `tests/initials-retry.test.mjs` — W1-P-N01 failed local score writes, interrupted initials and cleanup retries
- `tests/checkpoint-owner.test.mjs` — W1-P-N02 single-use Continue, rejected claims and stale game ownership
- `tests/pending-offers.test.mjs` — W1-S2-02 separate, equal and stale local finishes in two tabs
- `tests/serve-clearance.test.mjs` — W1-S5-09 first serve, guarded meter, stable cabinet, idle lesson and early lane change
- `tests/campaign.test.mjs` — pause during held flip, keys ignored behind menus, Esc navigation
- `tests/council-w1-c.test.mjs` — S1-02 two-thumb flip vs same-side two-finger nudge
- `tests/council-w3-b.test.mjs` — S1-03 key rebinding, mouse flipping, gamepad menu steering & stick nudge (`navigator.getGamepads`)
- `tests/council-w4-b.test.mjs` — S1-10 zero-lag flipper visual, P-N03 keyboard initials typing
- `tests/pipeline-w1-b05.test.mjs` — W6-S5-02 Launch button touch slop & text-scale growth
- `tests/pipeline-w2-b02.test.mjs` — W2-S3-04 phone-landscape cabinet touch flipping & nudging
- `tests/pipeline-w3-b03.test.mjs` — W5-P-N01 Initials Entry keyboard + gamepad D-pad/LB/RB/A/B (`navigator.getGamepads`), W5-S1-17 global `M` mute
- `tests/pipeline-w3-b04.test.mjs` — W5-S5-04 upper-table L/U/R nudge strip, Frame-1 lower flip, desktop middle-click nudge, gamepad Help tabs/scroll (`navigator.getGamepads`)
- `tests/pipeline-w3-b05.test.mjs` — W4-P-N01 same-frame zero-lag gamepad flip (`navigator.getGamepads`), `acc` reset on start/resume
- `tests/pipeline-w3-b06.test.mjs` — W4-S2-01 blur/pause/disconnect input hygiene, W4-S2-02 gamepad dual-rumble vibration (`navigator.getGamepads`)
- `tests/pipeline-w3-b23.test.mjs` — Ruling 26 flip refusal bound, Skip-tips pointer isolation
- `tests/pipeline-w4-b14.test.mjs` — W4-S5-01 gamepad menu navigation audio (`navigator.getGamepads`)
- `tests/pipeline-w4-b21.test.mjs` — W6-P-N04 `autoPause` during bonus interlude, `pause()` clears `launchPtr`
- `tests/pipeline-w7-b04.test.mjs` — W6-S5-03 0.8 s READY resume beat cancelled early by first flip/plunge/nudge
- `tests/android-edge.test.mjs` — Android Back gesture (2026-12-10): buttons clear the 32 px edge strips on Android, the 863x256 player frame keeps Launch on screen, one stray Back pauses the table, then the next leaves

## HUD, DMD, screens, layout & typography
- `tests/m2.test.mjs` — AC20–AC21 screens and 128x32 DMD
- `tests/m4.test.mjs` — AC27 layout and touch targets (`tools/check-layout.mjs`), AC30 contrast
- `tests/desktop-layout.test.mjs` — desktop backglass title clearance, W5-P-N03 narrow split-screen windows
- `tests/dmdart.test.mjs` — DMD mode-intro silhouette art
- `tests/council-w1-a1.test.mjs` — S2-03 Restart and Quit second-tap confirmation
- `tests/council-w1-b.test.mjs` — S4-01 scrolling callout duration
- `tests/council-w1-c.test.mjs` — S6-04 phone-landscape Menu/Launch/title fit
- `tests/council-w2-e.test.mjs` — S2-01 first-game coach tips (keys, touch, gamepad)
- `tests/council-w3-a.test.mjs` — S2-19 ball-save countdown on mode/status line
- `tests/council-w3-d.test.mjs` — S2-02 portrait ball number and mode pips, S2-04/S4-04/S4-05 feedback & Help
- `tests/council-w3-e.test.mjs` — S2-08 Derby mode-line format
- `tests/council-w3-f.test.mjs` — S4-07 Settings cabinet controls, P-N01 on-table callout banner
- `tests/council-w4-a.test.mjs` — S2-30 phone Help tabbed sections
- `tests/council-w4b-a.test.mjs` — K-07 Initials keyboard hint
- `tests/pipeline-w1-b02.test.mjs` — W5-S3-01 portrait header layout across 5 widths x 3 text scales
- `tests/pipeline-w2-b02.test.mjs` — W2-S3-04 phone-landscape table aspect, cabinet fit & coach placement
- `tests/pipeline-w2-b09.test.mjs` — W1-S3-01 live mode/multiball status on DMD and side line
- `tests/pipeline-w2-b12.test.mjs` — W1-S5-03 Launch A-P-S soft->hard chevron (CD-WF1-04)
- `tests/pipeline-w2-b13.test.mjs` — W2-S4-05 goal toast clearance
- `tests/pipeline-w2-b15.test.mjs` — W2-S4-03 Title `GOAL_LINE`, Daily cue, Easy/Standard/Expert pill (CD-WF5-01), Ball-1 DMD intro
- `tests/pipeline-w2-b20.test.mjs` — W1-S4-03 contextual onboarding coach ladder
- `tests/pipeline-w3-b02.test.mjs` — W5-S1-04 active-play telemetry, W5-S3-05 grouped Settings
- `tests/pipeline-w3-b05.test.mjs` — W4-P-N02 DMD priority preemption
- `tests/pipeline-w3-b10.test.mjs` — W5-S3-02 tablet/desktop overlay zones, W5-S3-03 phone-landscape `--table-w` and Title fit
- `tests/pipeline-w3-b11.test.mjs` — W5-P-N04 DMD `scrollLine` & clock freeze on pause, W5-S4-02 Brass-Detent press feedback
- `tests/pipeline-w3-b17.test.mjs` — W5-S2-01 semantic tokens, W5-S2-02 Rokkitt Bold 700 lock (CD-WF0-03), 5-shape Help legend, portrait mode pips
- `tests/pipeline-w3-b19.test.mjs` — W6-S2-03 apron instruction cards
- `tests/pipeline-w4-b05.test.mjs` — W2-S4-04 Game Over rotating next-mode tease & Daily bridge, W6-P-N01 qualifying High Score forward Game Over
- `tests/pipeline-w4-b16.test.mjs` — W5-P-N05 serve callout suppression, W5-S2-03 shared Scroll-for-more cue
- `tests/pipeline-w4-b18.test.mjs` — W5-S3-04 reserved `.score-line` height and `#score` crossfade
- `tests/pipeline-w4-b19.test.mjs` — W5-S4-04 queued `#toast` motion, W5-S4-05 DMD ease-out & `#power` precision
- `tests/pipeline-w4-b24.test.mjs` — W6-S4-07 dual-ring `--focus-ring` (CD-WF5-02), gilded `#boot-error` (CD-WF5-04)
- `tests/pipeline-w4-b27.test.mjs` — W1-S1-13 idle DMD actionable Hot Springs cues
- `tests/pipeline-w6-b03.test.mjs` — W6-S2-06 HUD says Mountain Tower, W6-S2-07 portrait mode pip initials & non-colour marks
- `tests/pipeline-w6-b05.test.mjs` — W6-S1-04 Valley climax HUD order, W6-S4-02 arch chip clears mode text (CD-WF6-17)
- `tests/pipeline-w6-b06.test.mjs` — W6-S5-03 Title difficulty pill label
- `tests/pipeline-w7-b04.test.mjs` — W6-S5-05 portrait mode pips scale with Text size, W6-S1-05 3-step Help ladder, W6-S2-04 phone status line keeps Next mode during save, W6-S2-05 Derby side-line race place

## Accessibility & reduced motion
- `tests/m4.test.mjs` — AC29 reduced motion & strobe <= 3 Hz, AC30 WCAG contrast
- `tests/pipeline-w1-b01.test.mjs` — W4-P-N05 reduced-motion inserts & DMD hold still
- `tests/pipeline-w1-b03.test.mjs` — W5-S4-01 steady `PRESS START`, live `prefers-reduced-motion` tracking
- `tests/pipeline-w1-b05.test.mjs` — W6-S5-01 3D steam/windows and 2D lamps still under reduced motion
- `tests/pipeline-w3-b03.test.mjs` — W5-S3-12 modal Tab/Shift+Tab focus trap, W5-S5-03 focus/high-contrast visibility
- `tests/pipeline-w3-b04.test.mjs` — W5-S5-05 ARIA roles, `#gl aria-hidden`, live-region announcements
- `tests/pipeline-w4-b24.test.mjs` — W6-S4-07 unified dual-ring `--focus-ring` (CD-WF5-02)
- `tests/pipeline-w7-b04.test.mjs` — W6-S5-06 Settings Vibration row shows `'Off while Motion is Reduced.'` via `aria-describedby`

## Facts, Scrapbook & docs sync
- `tests/m4.test.mjs` — AC35 every shown fact has a source (`tools/check-facts.mjs`)
- `tests/pipeline-w3-b18.test.mjs` — W6-S1-02 `PRD.md`, `art-src/PROMPTS.md` and Help copy sync
- `tests/pipeline-w4-b01.test.mjs` — W1-S1-01 `PRD.md` / `MECHANICS.md` pillars & Ruling 56 `README.md` touch/mouse docs
- `tests/pipeline-w6-b03.test.mjs` — W6-S2-03 (CD-WF6-16) all 51 Scrapbook facts reachable in play and hinted
- `tests/pipeline-w7-b05.test.mjs` — W6-S6-06 `REPORT.md` AC33/AC35, `TEST-CAMPAIGN.md` coverage, `tests/INDEX.md` check in `npm run verify`; W6-S6-04 CD-WF6-25 release-evidence rule & campaign spread

## Build, packs & CI checks
- `tests/m5.test.mjs` — AC33 bundle sizes and `vendor/three-r186.min.js` export match
- `tests/pipeline-w2-b05.test.mjs` — W3-S5-03 `tools/check-build.mjs`, `tools/pack-models.mjs`, `npm run verify`, `.github/workflows/test.yml`
- `tests/pipeline-w4-b13.test.mjs` — Ruling 61 `index.html` + `assets/art.js` keeps >= 40 KB headroom below 1,536 KB and parses cleanly
- `tests/pipeline-w7-b05.test.mjs` — W6-S6-06 `tools/report-stats.mjs --check` wired into `npm run verify`

## Soak, cross-engine & visual captures
- `tests/campaign.test.mjs` — (`--slow`) 150-game bot soak (stall + 60 min cap + length spread logged)
- `tests/pipeline-w6-b01.test.mjs` — (`--slow`) 10-game + multiball + tier-cycle GPU/heap leak soak
- `tests/engines.test.mjs` — W6-S6-06 cross-engine boot/play/audio/`file://` smoke (`npm run test:engines`: Firefox & WebKit; Chromium in default suite)
- `tests/visual.test.mjs` — frozen-clock playfield visual regression capture
- `tests/gates.test.mjs` — opt-in (`GATES=1`) review-loop performance gates (`tools/review-gates.mjs`)
- `tests/review.test.mjs` — opt-in (`REVIEW=1`) visual-campaign frames, close-ups and motion strips
- `tests/dec12-w2-b01.test.mjs` — W1-S1-04 opening skill-lane sync, W1-P-N03 connected Daily streak span, W1-S2-01 Coaster per-ball single-lap passage, W1-S2-03 optional hosted portal scores & direct link
- `tests/dec12-w2-b02.test.mjs` — W1-S3-14 serialized Daily & career finish commits by runId across real tabs, forced interleaving, mixed/denied/absent locks & no-IDB fallback, partial-failure retry, and blocked storage
- `tests/dec12-w2-b03.test.mjs` — W2-S4-10 touch upper/lower nudge & flip teaching + proportional Help zone map; W2-S5-01 open-play final 1-2 Row house hint tags; W2-S5-02 Valley collect armed predicate & steady dark-backed scoop contour
- `tests/dec12-w2-b04.test.mjs` — W2-S4-03 Title Play & Daily resolved rule terms visibly & accessibly before commit; W2-P-N02 multiball rescue lamps & steady arrow marks resolved after ordinary priorities with two-hole countdown
- `tests/dec12-w2-b05.test.mjs` — W3-S5-02 save legend clearance from 2D/3D bat sweeps; W3-P-N01 single-pixel-basis EffectComposer & explicit bloom sizing; W3-S2-09 final-pixel star occlusion gate & non-forcing 2D/3D perf telemetry; W3-S5-01 live plaque overflow/strip & projection/font cache refit
- `tests/dec12-w2-b06.test.mjs` — W3-P-N02 (CD-WF3-09) incomplete/missing-house/corrupted-GLB model pack rejection, selective pack invalidation, recovery across flat start/cold auto/context restoration, toggle reuse, and intact `file://` startup
- `tests/dec12-w2-b07.test.mjs` — W1-P-N05 Vapors Mystery real-benefit eligibility & fallback sound/label sync; W1-S2-09 Continue Boil window rebase & legacy hot-save cooling; W1-S4-03 multiball restart over lit Valley verification; W1-S5-05 Arlington jackpot ramp Tower progression & cap suppression
- `tests/dec12-w2-b08.test.mjs` — W1-S4-02 bounded Arlington mode assist, native-shot recharge, held/Continue persistence, and paired bot policy trials; W1-S1-09 restored Arlington approach windows (>= 0.06 roll & cradle)
- `tests/dec12-w2-b09.test.mjs` — W1-S5-02 spent Arlington lock coach/lamp eligibility revalidation; W1-S5-03 flat raised ramp/wire/steel horizon, stationary exterior glass catches, and local hardware contact light spill
- `tests/dec12-w2-b10.test.mjs` — W2-P-N03 guarded 320–430 portrait & desktop local High Scores card width, focus, rotation, and hosted Share Score isolation; W2-S3-01 3D kickback raised dark star socket, keyline, optional rim, and halo above brass plate below moving steel
- `tests/dec12-w2-b12.test.mjs` — W1-S3-10 guarded 320–430 portrait, short landscape & desktop Records tabs, 28-day chronological Daily calendar, >=44×44 visible hit areas, uncut day detail, rotation/storage preservation, and Back focus return
- `tests/dec12-w2-b13.test.mjs` — W2-P-N01 (CD-WF2-12) landscape coaching across 844×390, 568×320 & 863×256 (tips on/off, Android guards, safe areas, 100/115/130% text, High & flat): keeps 6 modes, fitted live status, score, >=44×44 controls, painted backglass, >=4.5:1 contrast, zero camera refit, busy-toast deferral, and clean rotation & Skip
- `tests/dec12-w2-b14.test.mjs` — W3-S2-04 (merged W3-S4-01, W4-S4-08, CD-WF3-13) per-switch jackpot & payoff origin anchoring within 13.5 mm (all 8 Bathhouse Row faces + Arlington rampMade + real physics contacts), same-hit peak coalescing without doubling, distinct simultaneous hit preservation, dimmer neighbor rail spill, centered fanfare pan (S5-02), and reduced-motion local steady feedback across 2D and 3D tiers
- `tests/dec12-w2-b15.test.mjs` — W3-S3-02 flat hotel dark entrance, two-facet caps, held rectangular window bays vs open-lane cue, Arlington release, 3 tower mast steps + 3/3 crown cap & per-house eaves; W3-S3-03 (merged W3-S5-09) flat split apron wings, recessed drain throat, front sill, drainDropZ lip descent, and shared hardware.js plunger/collar/spring parity
- `tests/dec12-w2-b16.test.mjs` — W1-P-N04 bot manual-plunge launchReady eligibility & delay reset; W1-S3-04 per-ball 1-to-1 make attribution, left-only Reserve cradle gate, endpoint-span shotLine & per-house best-cradle reporting; W1-S3-01 Bathhouse Row & Vapors aimable geometry (>= 0.03 per house); W1-S3-02 raw Expert left-drain route telemetry & orbit-guide exit tuning
- `tests/dec12-w2-b17.test.mjs` — W3-P-N03 (merged W4-S2-06/S1-03/S3-07/S4-06/S5-06) unified 2D/3D autoPull seated-ball contact, sub-tick handoff & audio-visual sync; W3-S5-07 (merged W3-S1-08) bumper cap dark-enamel 143°F contrast & distinct 2D/3D cap emblems across heat stops and compact phone scale
- `tests/dec12-w3-b01.test.mjs` — W4-P-N04 (merged W5-S4-03/S1-04, W6-S5-06/S2-05) immediate goal-toast withdrawal on live play with <=1 achieve/live publication; W4-S3-03 shared visualOrigin contact anchoring, towerHeat sw tagging, and dark-hole/bumper-cap recess protection; W4-S3-04 cause-tagged single-pass accent arbitration (<=2 switch accents, 1 peak, regional <=3 peaks/s cap, visible-range steam)
- `tests/dec12-w3-b02.test.mjs` — W4-S2-03 (merged W4-S1-07) committed manual plunger stroke protection against 0–6 tick re-presses; W4-S2-02 gamepad loss cancellation & plunger draw ownership; W4-P-N02 gamepad mode-transition poll consumption across Pause/blur/visibility/portal; W4-S4-04 same-switch stacked DMD award receipts, live hurry timer & spent retirement
- `tests/dec12-w3-b03.test.mjs` — W4-P-N03 cross-tab keybinding change reconciliation & pause cleanup safety; W4-S2-04 cross-source flipper side owner aggregation, contributing-touch chord removal & pause/loss/tilt/menu flush; W4-S1-06 frozen play clock, interpolation, kickPrep/autoPull & DMD active/queued age through READY
- `tests/dec12-w3-b04.test.mjs` — W4-S4-02 (merged W4-S5-04) order-independent strongest-active music duck arbitration, longer shallow tails, live-equivalent ducked renders & bonus pause/skip; W4-S4-01 per-earning opportunity token binding & spent-opportunity retirement (lock, extra ball, Valley)
- `tests/dec12-w3-b05.test.mjs` — W4-S1-02 swept drawn-bat / field-steel phase resolution across 3D & 2D (approach side, <=1 CSS px penetration, keyboard & lower touch, mirror/near-miss/cradle/release/reversals, untouched sim/free-flight); W4-S1-04 flat saucer contact-shadow ease-in, held-ID & hole-matched kickPrep release-side lip mark, steady reduced-motion cue & READY freeze parity
- `tests/dec12-w3-b06.test.mjs` — W5-S4-04 live-state DMD/callout/#live opportunity retirement across active, queued, dequeue, and Pause; W5-S5-04 static non-color plunger release-band cues; W5-S3-05 Arlington clear-space callout docking and single reading order
- `tests/dec12-w3-b08.test.mjs` — W5-P-N01 (merged W6-S2-03) Records rotation & two-tab storage session preservation: selected/focused day & uncut detail, section-anchored Scrapbook/Goals/Overview reading position, focusable #rp-a/b/c sections with unclipped inset dual-ring focus, sticky-detail >=44x44 live clearance at 320px/130%, and Back opener focus restore
- `tests/dec12-w3-b09.test.mjs` — W6-S5-03 (CD-WF6-33) serve- and step-bound `#live` launch/coach prompt expiry across queue and active DOM node: fast skip + 600 ms launch, unskipped launch (queued & active), pause during charge, serve change, and single urgent warning delivery
- `tests/dec12-w4-b01.test.mjs` — W1-S2-04 (merged W1-S4-04) mode bonus union of `modesPlayed` and `held` index across six-played held retry, first-time hold, win/timeout/tilt, `5×` multiplier, Valley round banking, and displayed Help schedule
- `tests/dec12-w4-b02.test.mjs` — W1-S3-07 shared `derbySurging` predicate across `tickMode`, `derbyScreen`, `sceneMix` crowd updates, reduced motion, and pause shifts; W1-S3-03 `tools/balance.mjs` duration split (`live`, `replacement` serve/refeed, `cradle`, `multiball`, `extraBall`) and Standard 0.8 short-session verification
- `tests/dec12-w4-b03.test.mjs` — W2-S4-02 (`pb-coach-idle-serve`) patient 61 s first serve across lane change, cancelled pull, pause/resume, mid-lane ascent vs real shooter-lane departure, flip, returned ball save vs new manual serve distinction, and voluntary Skip on desktop (`1280×800`) and small phone (`320×568`)
- `tests/dec12-w4-b04.test.mjs` — W2-S5-04 (`pin-s5-jp-choice`) paired Orbit/Reserve Arlington jackpot relight cue in DMD, `#modeline`, `#callout`, lamps, and Help (standalone & stacked with mode/save/Mystery); W2-S5-05 (`pin-s5-fact-recovery`) bounded DMD priority queue with `factsNew` tracking, Scrapbook `NEW` highlights and copy recovery across reload, Practice control, and blocked storage
- `tests/dec12-w4-b05.test.mjs` — W3-S2-06 (`superior-socket-floor`) exact 0.06/0.42/0.62 flat plastic endpoint search, local interval refinement, contained socket backing inside bezel, per-tier 1.5:1 unlit floor (above/below & neighbor glow) and >= 3:1 wanted contrast across DPR 1 & 2 on desktop & mobile in 2D and 3D High/Medium/Low
- `tests/dec12-w4-b06.test.mjs` — W3-S2-08 (`one-neon-live-base`) single 1.5 neon live baseline in `TOY_FINISH` with immutable per-material glow base caching and zero drift/spill across High/Medium/Low and reduced motion; W3-S4-02 (`flat-inventory`, `pin-w3-art-union`) disjoint `assets/art.js` + deferred `assets/art3d.js` split from `art-src/art.json`, SHA-256 manifest/build checks, interrupted/missing/corrupt retry, reversed load order, WebGL context restore medallion continuity, and offline `file://` verification
- `tests/dec12-w4-b07.test.mjs` — W3-S4-08 (`CD-WF3-10` / `quiet-handoff`, `pin-w3-pull-handoff`) dedicated `canHandoff3D()` guard in `buildAndSwap`, timeout yield & reschedule across loose-ball rallies, touch hold at `y79.5`, cancel glide, rebound, release/departure, and automatic feeds, synchronous pre-show recheck, and single-disposal cancellation on 2D selection and WebGL context loss
