# Art provenance and prompts

All painted art is original, made with OpenAI image generation through the Codex plugin (`codex:codex-rescue`),
starting 2026-11-01. Raw PNGs in this folder are git-ignored. The packed pictures are archived in `packed/` (tracked: the repo's only
copy of the paintings, do not delete them) and ship as data URLs in `assets/art.js` (`art.json` → `tools/build-art.mjs`, which
takes a raw PNG from this folder if it is there and the archived picture if it is not; after packing a new PNG, copy
`tools/out/art/<name>.webp` over the archived one). `pf-mountain` and `pf-row` ship as 512 px squares, archived at that size too
(`<name>-512x512.webp`); `pf-promenade` and `pf-vapors` (its potted palms, CD-WF1-07; nothing draws it since W1-S1-11) are archived and no longer ship. In game every mode painting is cover-cropped to its square middle and
night-graded toward midnight violet in code (`MODE_ART.night` in `src/js/gfx/view3d.js`, the Derby's daylight the most); the files are untouched. 3D toys are our own Blender models (`blender/toys.py`). Everything else (playfield base,
inserts, lettering, DMD, plastics patterns) is drawn in code.

Every prompt carries the same constraints:
- original art for an open-source (MIT) pinball video game set in Hot Springs, Arkansas
- **no text, letters, numbers, signage words or logos** anywhere (titles and labels are set in code)
- no real or recognisable people; any people small and generic
- do not imitate any living artist or any existing pinball machine's artwork
- frameless (no borders drawn in), so the game can crop and frame it

## House style (set by the pilots)
"A mid-century American pinball backglass painting: bold gouache and airbrush, saturated night palette of deep
midnight blue and violet with deco gold, neon red and turquoise accents, warm cream-brick and red-tile
architecture lit from within, soft glowing steam, crisp confident ink outlines, gentle halftone grain, dramatic
but clean composition." Palette anchors (from `shared/design/tokens.css`): midnight #14121F, deco gold #D4AF37,
neon red #FF3B3B, neon blue #4FC3FF, cream brick #E6D7B5, red tile #A9432C, Maurice green #4E7D5B,
thermal teal #2A9D8F, turquoise #3FBFB5, coral #F26B5B.

## Pieces
| File | Size | Prompt summary |
|---|---|---|
| `pilot-backglass.png` → `backglass.png` *(retired v1.0; superseded by v1.1.0 `backglass.webp` in Revisions below)* | 1024×1536 | House style. Hot Springs, Arkansas at night, seen from Central Avenue: the row of 1910s–20s bathhouses glowing along the left (a tiled dome with a copper lantern, twin stepped towers, red-tile roofs, a stained-glass skylight glow), clouds of steam rising from thermal springs on the wooded mountain behind, a tall lattice observation tower with a lit deck on the ridge, a 1950s supper-club canopy with neon tubes (no words) at lower right, a racehorse silhouette in the clouds, magnolia leaves framing the bottom corners. Leave the top 22% as dark sky with soft stars and steam (the title is set there in code). |
| `pilot-pf-mountain.png` → `pf-mountain.png` | 1536×1024 | House style, evenly lit, viewed from almost straight above (a playfield painting): the wooded slope of Hot Springs Mountain with grey-white tufa terraces, steaming turquoise spring pools and cascades, stone spring boxes, a winding gravel path, pine and oak canopy, warm lamplight glow at the edges. No sky, no horizon. |
| `pf-promenade.png` | 1536×1024 | House style, evenly lit, from almost straight above: the brick Grand Promenade walkway with magnolia trees, iron lamp posts and benches, cream marble and terrazzo paving with deco fan patterns, puddles reflecting neon, fallen magnolia petals. No people. |
| `pf-row.png` | 1536×1024 | House style, evenly lit, from straight above: decorative hexagonal white-and-green bathhouse floor tile and cream marble with brass inlay lines, wisps of steam. A seamless-looking texture. |
| `pf-derby.png` | 1024×1024 | House style: three racehorses with jockeys in fictional geometric silks (hoops, diamonds, chevrons) galloping toward the viewer on a dirt track at dusk, grandstand lights blurred behind. No numbers, no words. |
| `pf-vapors.png` | 1024×1024 | House style: a 1960 supper club entrance canopy at night with turquoise and coral neon tubes in abstract shapes, a starburst, potted palms; no words, no letters. |
| `pf-raid.png` | 1024×1024 | House style, sepia-tinted newsprint feel: a pile of old three-reel slot machines in a gravel pit under a night sky, no people, no words. (Documented: seized slots were crushed and burned in 1967.) |
| `pf-tub.png` | 1024×1024 | House style: a decorated clawfoot bathtub on wheels splashing down a brick street, water flying, rubber duck on the rim, small generic pushers seen from behind, no words. |
| `pf-coaster.png` | 1024×1024 | House style: an early-1900s wooden roller coaster on a wooded hillside at dusk, strings of bulbs, no words. |

## Revisions
| File | Why | Prompt summary |
|---|---|---|
| `pf-mountain-v2.png` (replaces the pilot in game) | loop-0 review: the turquoise terraces read as Pamukkale, not Hot Springs | wooded oak-hickory-pine slope, small grey tufa mounds with moss, one modest steaming cascade into a stone pool, stone spring boxes, the promenade wall and railing along the bottom; muted water |
| `backglass-v2.png` (replaced the pilot in v1.0) | loop-0 review: palms read as the Riviera | repaint of the pilot keeping its composition; palms replaced by southern magnolia, oak and crepe myrtle |
| `backglass.webp` (v1.1.0 repaint, 2026-11-02; **shipped & protected untouched per `CD-WF2-01`**) | v1.1.0 repainted-backgrounds pass (`REPORT.md` §Update) | elevated aerial twilight-to-night view looking north up wet reflective Central Avenue in Hot Springs, Arkansas: Bathhouse Row's grand lit bathhouses along the right, commercial brick storefronts and vintage 1920s–30s cars along Central Avenue, the glowing twin-towered Arlington Hotel crowning the head of the valley against wooded Ozark slopes (oak, pine, magnolia, crepe myrtle; zero Riviera palms per `CD-WF1-07`) beneath a dark starry sky reserved for the title, framed in the lower corners by southern magnolia blossoms and pink crepe myrtle; zero baked-in text |
| `pf-full.png` (layout painting, in game until loop 7) | loop-1 review: zones read as separate rectangles | one continuous playfield painted over `playfield-guide.png` (rendered from the physics geometry): mountain and spring at the top, promenade wall behind the banks, terrazzo deco plaza with a fan down to the flippers |
| `pf-full-v2.png` (in game from loop 8) | loop-7 review: busy foliage under the bumpers; the Promenade and spring not recognisable | edit of `pf-full.png`: the top third repainted as the Grand Promenade with railing and lamps over a calm Display Spring pool and cascade, bumpers placed over water and tufa, lower plaza unchanged |
| `pf-derby.webp` *(future art-workstation polish note, `W3-S3-05`)* | WF-3 audit: generated dusk background carries Bathhouse Row dome/tower motifs and hillside cliffs onto the racetrack grandstand | In game, `MODE_ART.night['pf-derby']` (`#c2b7e4` multiply tint in `src/js/gfx/view3d.js`) blends the dusk painting into the cabinet's midnight palette without modifying the shipped file. If repainted later on the art workstation, depict a flat-land Oaklawn-style dirt oval and grandstand (no Bathhouse Row domes, twin towers, or steaming mountain cliffs; no logos, words, or numbers per `research/town-content.md` §14). |

## Checks done on every image
- Text: none at full size (inspected with the Read tool).
- People: small and generic.
- In game, paintings are decorative illustration, never presented as photographs.
