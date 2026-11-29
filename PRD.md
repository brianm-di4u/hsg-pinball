# Spa City Pinball: product requirements

Step D of `shared/SESSION-BRIEF.md`. The ideal version of the game, with numbered acceptance criteria (AC).

## 1. Vision and pillars
An original, top-down 2.5D pinball table set on Bathhouse Row in Hot Springs, Arkansas: steaming thermal
springs at the top, the eight historic bathhouses across the middle, the Mountain Tower ramp up the right, and
Central Avenue's orbit up the left. It should look as good as the collection's best 3D work and play like a real
table.

### Target Experience (`WF-1`)
- **Primary Target Experience — Mastery of Skill**: deliberate, physics-true flipper control (cradling, aiming,
  skill-shot plunging, cross-table combo routing, and strategic mode + multiball/Boil stacking) where every drain
  or miss teaches an actionable physical adjustment.
- **Secondary Target Experience — Thrill & Sensation**: immediate 5-minute arcade spectacle powered by steaming
  143 °F thermal springs, gilded-spa / deco-neon presentation, amber DMD ceremony, glowing inserts, and period
  swing/jazz escalation.
- **Explicit Anti-Goals**:
  1. Never soften Expert tournament rules or qualify Valley of the Vapors Wizard Mode via lost modes (`CD-WF1-03`, `CD-WF1-05`).
  2. Zero opaque RNG traps or visual-mechanical lies (no silent no-op Mystery awards, no hidden clocks, no dead flashing arrows).
  3. Zero external network calls, online leaderboards, voiced speech call-outs (`CD-WF0-08`), Vapors mode-choice pickers (`CD-WF0-09`), real-money gambling, or gangster violence as flavor (`CD-WF0-10`).
  4. Zero mid-ball Standard kickback re-lighting (`CD-WF0-05`, `CD-WF1-01`) and zero Riviera/tropical palm motifs in Hot Springs playfield or wizard art (`CD-WF1-07`).

### Pillars
1. **Real pinball feel.** Fast, fair, physical: flippers that cradle, catch and aim; ramps that reject weak shots.
2. **Readable at a glance.** Top-down camera, a clear lamp language (shape and colour), everything visible on a phone.
3. **Hot Springs, accurately.** Every shown fact comes from `research/` with hedges where sources disagree.
4. **Juice.** Lamps, bloom, steam, coils, callouts, light shows.

## 2. Players
Casual browser players (desktop and phone) who want a few minutes of play; pinball fans who will learn the
rules for high scores. Keyboard, touch and gamepad.

## 3. Modes of play
- **Standard game**: 3 or 5 balls (setting), Easy / Standard / Expert table difficulty, single player, local Top-10 high-score tables partitioned by length (3/5 balls) and difficulty (`OQ-WF1-01`).
- **Daily table**: one FNV-1a date-seeded Standard 3-ball table per day with a shared rotating starting mode, 28-day calendar history and streak tracking, and single-use crash recovery (`CD-WF6-02`).
- **Practice**: unlimited ball saves, no high score or records (settings toggle).
- **Attract**: light show, DMD fact rotation and high scores when idle on the title.

## 4. Rules
### 4.1 Table features
| Feature | What it is | Scores |
|---|---|---|
| S·P·A top lanes | 3 rollovers; flippers rotate the lit lanes | 1,000 each (+2 °F springs); all 3 → bonus multiplier +1 (max 5×; at 5× pays 25,000 + +10 °F), lights Mystery at the Vapors, lanes reset |
| Skill shot | one lane lit at plunge (soft A to hard S marks, `CD-WF1-04`) | 25,000 (+25,000 per skill shot this game, max 100,000) |
| Thermal Springs | 3 pop bumpers (Display Spring, Spring No. 46, Hot Water Cascade) | 500 + 10 × temperature; +3 °F per bumper hit (+2 °F S·P·A rollover, +5 °F 3-way+ combo, +10 °F Mystery or 5× S·P·A) from 100 °F; at 143 °F the springs **boil** for 30 s: **2× playfield multiplier** across Bathhouse Row, combos, modes and multiball jackpots (capped at 8× in Valley), then temperature cools to 120 °F (`CD-WF1-06`) |
| Bathhouse Row | 8 standup targets, Superior → Lamar | 3,000 each lit (unlit 500); completing the Row lights **Grand Soak** at the Vapors (a duplicate Row while lit upgrades Grand Soak to 1.5×) and shows each bathhouse's fact once |
| Mountain Tower ramp | ramp, turnaround, wire to the right inlane | 10,000 + 5,000 per tower level; each ramp lights a lock, and lit locks stack (up to 3); every 3 ramps raise the tower a level (Woolman, Rix, Mountain Tower) |
| Central Avenue orbit | left orbit with spinner | orbit 7,500; spinner 100 per spin; spins fill the **Fifth Season** meter (300 spins → extra ball lit, up to 2 extra balls per game; every 300 spins past the cap pays a 50,000 Fifth Season bonus) |
| Reserve Street lane | the right channel up beside the ramp | 5,000; lights Mystery at the Vapors; a combo shot |
| The Vapors | scoop | starts the next rotating mode (`CD-WF0-07`) or collects lit Grand Soak / wizard / stacked extra ball; mid-mode/multiball pays a lit mystery award (earned via Reserve Street, S·P·A completion, or a 3-way+ combo); 5,000 |
| Arlington lock | centre saucer behind the Row | when lit, locks a ball (3 locks start **Arlington Multiball**); scores a high-skill center-shot bonus during any active mode (`W1-S4-06`) and a wizard shot during Valley of the Vapors; otherwise 2,500 and kicks out. Lock 1 is lit at the start of each game and after each Arlington Multiball (`OQ-WF7-W2-01`) |
| Slingshots | | 110 |
| Inlanes / outlanes | | 1,000 / 5,000 |
| Combos | ramp, orbit or Reserve within 3 s of another major shot (Vapors or Arlington Lock cash in an active chain) | 20,000 × combo count + 10,000 cross-table bonus when switching sides (capped at 5× / 100,000 unboiled; 2× during Boil); 3-way+ combos warm springs +5 °F and light Mystery |

### 4.2 Modes (started at the Vapors, rotating start each game; one at a time, 40–45 s each)
| # | Mode | Goal | Award |
|---|---|---|---|
| 1 | **Bathhouse Soak** | Two neighbouring bathhouses are lit and the pair moves one house along the Row, north to south, every 4.75 s (blinking for the last second), and on past each one hit, stepping past a pair with no house a flipper can aim at well (interim, see below); hit 5 lit bathhouses ("a course of baths") | 15,000 per bath, 50,000 completion |
| 2 | **Derby Day** | Ramps, orbits and Reserve shots advance your fictional horse against three rivals on the DMD, and the Arlington lock twice as far; finish first (2nd place pays 50,000 consolation) | 25,000 per advance, 150,000 for a win |
| 3 | **Raid! 1967** | Troopers search the clubs: hit 3 lit Bathhouse Row targets ("club leads", `CD-WF1-02`; drawn by how well a flipper can aim at each house, interim, see below), then shoot the Vapors to collect a hurry-up counting down from 200,000 (the third target leaves at least 12 s on the clock) | 20,000 per lead + hurry-up value |
| 4 | **Tower Climb** | 3 ramp shots climb Woolman → Rix → Mountain Tower (216 ft) | 40,000 × level, 100,000 at the top |
| 5 | **Tub Race** | Alternate left and right shots (orbit ↔ ramp/Reserve) 5 times | 30,000 per leg |
| 6 | **Coaster Hill** | Orbit/spinner laps (35,000) and Mountain Tower ramp bonus drops (45,000); 4 laps | 35,000 per lap / 45,000 per ramp drop |
Finishing (or timing out of) a mode marks it played; completing it marks it **won**. A mode's clock pauses while every ball in play is held in a saucer or riding the Mountain Tower ramp or wireform (`W6-S3-04`). A mode the ball drains out of with
something made is held over (`W1-S2-06`): it is the next one the Vapors serves, and it comes back with its count and a full clock. Timing out one shot shy pays a named near-miss bonus (with a brief grace window while a ball is on the ramp or orbit), and a lost mode keeps part of its progress when it cycles back around (`W1-S4-07`). **Two won modes** light
the extra ball at the Vapors once (`LADDER.ebWins = 2`). **Four won modes** light the wizard mode, **Valley of the Vapors** (`LADDER.wizardWins = 4`, `CD-WF1-03`).

**Interim until the WF-1 geometry move lifts every house over 0.03** (owner decision OQ-WF6-R3-02, `W6-S3-02`): on today's table four
bathhouses sit under the 0.03 aim floor (Superior and Ozark have no aim window at all, Hale 0.01, Lamar 0.02; `table-spa-city.js` `ROW_AIM`).
So the Raid draws its lit targets weighted by each house's widest aim window over the floor (capped at 1; a house with no window is never
drawn, and the Round 1+ shift steps past it), and Bathhouse Soak steps past a pair with no house at the floor (today Superior and Hale).
The Raid stays on the Row (`CD-WF1-02`). With every house at the floor the weights are equal and nothing is skipped, so the rule is removed then.

### 4.3 Multiballs
- **Arlington Multiball** (3 balls): ramps light the lock, and lock 1 is lit at the start of each game and after each Arlington; 3 locks start it. Jackpot at the ramp (lit after any
  orbit or Reserve shot), starting at 75,000 + 25,000 × tower level and rising by 25,000. 15 s ball save on Standard (20 s Easy, 0 s Expert).
- **Grand Soak** (2 balls): from a completed Row. Every bathhouse target is a jackpot (20,000 × balls in play, 1.5× if a duplicate Row upgraded it);
  the Vapors scores a 250,000 super jackpot when all 8 are re-hit.
- **Valley of the Vapors** (wizard, 3 balls, 62 s): all five lanes (including Arlington Lock) and Bathhouse Row feed the pot (`50,000` base shot, multiplier doubling every 10 s up to 8×; Boil also doubles up to the 8× cap); 6 shots arm the Vapors collect, and completing Bathhouse Row arms a 2× Super Collect. Timeout stops wizard scoring and enters a single-ball cooldown before advancing to mechanically remixed Rounds 2–5. The nickname is real; the "neutral ground" story is labelled legend if shown.
- **Restart Multiball** (`W1-S4-07`): dropping to one ball in Arlington Multiball or Grand Soak opens a once-per-multiball
  10 s hurry-up; shooting the Arlington or the Vapors restarts the multiball.
- **A mode and a multiball at once** (`W1-S2-02`): a mode keeps running under Arlington Multiball or Grand Soak, mode steps pay +50%, and a
  shot counts for both (a bathhouse under Grand Soak is a jackpot and a bath or a Raid target; one Vapors shot pays the
  super jackpot and the Raid's hurry-up). The inserts light both, and the display and side line name both. The wizard
  pauses a running mode instead of ending it; the mode runs on with the time it had once the Valley is over.

### 4.4 Ball and game
Ball save 10 s on Standard (20 s Easy, 0 s Expert); outlane kickbacks 1 per side per ball on Standard (`CD-WF0-05`, 5 Easy, 0 Expert); tilt warnings 2 before tilt on Standard (3 Easy, 1 Expert); extra balls (shoot again, capped at 2 per game); end-of-ball bonus = (bathhouses × 2,000 +
tower levels × 10,000 + modes won × 15,000 + modes only played × 5,000 + banked wizard-round mode bonus + spins × 10) × bonus multiplier; match (last two digits, stamped in records); top-10 high scores with 3-letter initials partitioned by 3/5 balls and Easy/Standard/Expert difficulty.

### 4.5 Mystery award (the Vapors, slot-reel animation on the DMD)
Lit by Reserve Street, S·P·A completion, or a 3-way+ combo (`W6-S3-02`). Seeded draw from: 10,000 · 25,000 ·
light lock · +10 °F springs · advance tower · light extra ball (rare) · ball save 15 s · bonus +1×. State-ineligible
awards are filtered out before drawing (`W1-P-N02`): no ball save on Expert, no lock during multiball or when
locks are maxed, no heat during active Boil, no bonus +1× at 5×, and no extra ball once the 2-EB cap is reached.
Reel symbols are original (cherries, bells, horseshoes, a steam cloud), no real machine's art.

## 5. Hot Springs content map
All facts from `research/town-content.md` (sources and hedges there).
| Where | Content |
|---|---|
| Bank targets | the eight bathhouses in Row order, each with a façade toy and one callout (Superior 1916 … Lamar 1923) |
| Pop bumpers | spring names, 143 °F, 47 springs, ~4,400-year-old water |
| Ramp | Woolman tower 1877, Rix tower, Mountain Tower 216 ft (1983) |
| Orbit | Central Avenue; Oaklawn "since 1904/05", first Arkansas Derby 1936, the "Fifth Season" |
| Vapors | opened 1960; the August 1967 state police raids (slots seized, crushed and burned at a gravel pit) |
| Lock | the Arlington (rebuilt in 11 months; Capone room 443 only as "reportedly") |
| Attract | reserved April 20, 1832; national park 1921; "The American Spa"; "Valley of the Vapors" |
Rules: no logos, no endorsement, no real living people, legend always labelled, mechanics never presented as
historical simulation (`research/00-INDEX.md`, `game-hooks.md`).

## 6. Screens and flow
Title (attract) → Play / Settings / Help / High scores → game (table + DMD + backglass) → pause → end of ball
bonus → game over → match → initials → high scores → title.
- Desktop (landscape): table centred at full height, backglass painting left, DMD and score panel right.
- Phone (portrait): DMD strip above the table; the table fills the rest; on-screen hints for touch.
- Phone landscape: table centred, DMD at the side.

## 7. Art direction
Gilded-spa daytime playfield art (cream brick, marble, red tile, Maurice green, brass) under deco-neon
lighting (midnight, deco gold, neon red and blue) with thermal-water teal for the springs and motor-hotel
turquoise and coral for the Vapors (`shared/design/tokens.css`, `research/visual-style-guide.md`).
Painted playfield, backglass and plastics by Codex from Blender layout renders; 3D toys modelled in Blender
(bathhouse façades, Mountain Tower, bumper caps, flippers, ramp and wireform, Vapors sign, Arlington). PBR
materials, a chrome ball reflecting the room, lamp bloom, soft shadows, steam particles.

## 8. Audio direction
WebAudio synthesis only: coil thunks, rubber pops, bumper "spring" chimes with a steam hiss, spinner ticks,
ramp rumble, saucer kicks, a jazzy synthesized loop per mode (title, main, multiball, wizard), DMD callout
stingers. Volume, sound and music settings.

## 9. Accessibility
Keyboard-only play; contrast ≥ 4.5:1 for UI text; lamp language uses shape plus colour (arrows, stars,
circles); `prefers-reduced-motion` and a motion setting disable shake, slow motion and full-screen flashes;
no strobe faster than 3 Hz; text scale setting; screen-reader labels for menus and a live region for score and
callouts; adjustable flipper keys.

## 10. Performance budgets
60 fps on a mid-range laptop (High tier, real GPU); playable on a phone (Low tier, SwiftShader floor ≥ 30 fps
of sim-correct play); `index.html` ≤ 2 MB, lazy asset packs ≤ 6 MB total; interactive in ≤ 2 s; zero network
requests; works from `file://`.

## 11. Acceptance criteria
### Physics
- **AC1** 4,000 seeded random drops all drain: none escape, none stick for 4 s, none end inside a wall.
- **AC2** No tunnelling: balls fired at 6.5 m/s at every wall, post and flipper stay inside the table.
- **AC3** Every major feature (ramp, orbit/spinner, Reserve lane, Vapors, lock, all 8 bathhouses, top lanes) is
  reached from both flippers across inlane, drop and cradle feeds (`tools/shot-map.mjs`).
- **AC4** A held flipper cradles a ball coming down the inlane within 1.5 s; releasing it lets the ball roll off.
- **AC5** Sim is deterministic: the same seed and timed inputs give identical state after 60 s.
- **AC6** Flip timing applies to the substep (≤ 1.1 ms), not the tick.
- **AC7** A full plunge reaches the top arch; a soft plunge falls back to the plunger or into the field.
### Rules
- **AC8** Ball lifecycle: serve, ball save, drain, bonus, next ball, game over after the last ball.
- **AC9** Skill shot awards only for the lit lane within 4 s of the plunge.
- **AC10** S·P·A lane change follows the flipper buttons; completion raises the bonus multiplier to at most 5×.
- **AC11** Pop bumpers raise the spring temperature and boil at 143 °F as specified.
- **AC12** All 8 bathhouses complete the Row and light Grand Soak; targets show their facts.
- **AC13** Ramps raise the tower every 3 and light the lock; 3 locks start Arlington Multiball with 3 balls.
- **AC14** Each of the 6 modes starts at the Vapors, runs its timer, can be completed, and scores as specified.
- **AC15** Grand Soak and the wizard mode start and end correctly (multiball ends at one ball).
- **AC16** Tilt: warnings then tilt; tilted ball scores no bonus; the next ball plays normally.
- **AC17** Ball search frees a ball still for 5 s.
- **AC18** Extra ball, match and high-score entry work; scores persist across reloads.
- **AC19** Mystery award draws are seeded and every award applies its effect.
### Presentation
- **AC20** Title, help, settings, pause, game over, initials and high scores screens exist and are reachable by
  keyboard, touch and gamepad.
- **AC21** DMD shows score, ball, callouts, mode status and animations legibly at both viewports.
- **AC22** 3D table renders with bloom on lit inserts, shadows, chrome ball, steam on the springs, all toys.
- **AC23** Lamps reflect rules state (lit targets, lock, modes, multiplier) with shape-coded inserts.
- **AC24** Light shows play on attract, mode start, multiball and wizard.
- **AC25** Sounds play for every switch kind; music per scene; sound and music settings work.
- **AC26** Settings persist: sound, music, volume, motion, balls per game, quality tier.
### Platform
- **AC27** Desktop 1280×800 and phone 390×844 layouts have no overflow; touch targets ≥ 44 px.
- **AC28** Touch flippers and plunger work on the phone viewport; keyboard and gamepad on desktop.
- **AC29** Reduced motion: no shake, no slow motion, no full-screen flashes; nothing strobes above 3 Hz.
- **AC30** UI text contrast ≥ 4.5:1.
- **AC31** 60 fps High tier on a real GPU; Low tier works on SwiftShader; quality tier switch works.
- **AC32** Zero console errors, zero network requests, works from `file://`.
- **AC33** `index.html` ≤ 2 MB; interactive in ≤ 2 s.
- **AC34** Runs with `localStorage` blocked.
- **AC35** Every shown fact has a source key (`tools/check-facts.mjs`).

## 12. Out of scope
Multiplayer (2–4 players), online leaderboards, a table editor, more than one table, real-money or
gambling mechanics (the slot reel is a cosmetic award animation), VR, licensed music.
