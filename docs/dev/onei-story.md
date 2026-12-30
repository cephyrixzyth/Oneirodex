# Onei and the lantern route (story and scene design)

> **Doc status:** Active (design; the owner accepted every recommendation on
> 2026-12-10). Phase 1 is implemented in `frontend/member-app/src/onei/`: the
> 75 chapter-one scene records, the layered SVG renderer and the empty-library
> placement. Phase 2 is implemented: `GET /api/onei/world`
> (`oneirodex/utils/onei_world.py`) counts the household's night from the day
> the city was first seen plus one night per household milestone reached
> (games, plays, a second member), capped at the chapter's last night; the
> member app shows the scene on an idle screen after five untouched minutes
> (off per device in Preferences; not on Trailers, VR or Chat, nor while
> media plays; since then animated, see "The show" below) and on empty library, favorites and wishlist pages. Browsers
> fall back to their own night count when the server cannot answer.
> Phase 3 is implemented: a horizon glow at dusk and before dawn, and a
> weather pass (clear, rain, fog, snow) laid over any scene. The weather is
> picked per local day so every member sees the same sky, snow only falls in
> December to February, a caption that names the weather wins, and reduced
> motion stops the drift. All colors are theme tokens. Phase 4 cover
> backdrops: `oneirodex/utils/onei_cover_backdrop.py` paints the same three
> places (skyline, water or ground, lamps lit in the theme accent) along the
> foot of every themed "no cover" cover, under the title scrim; the place is
> picked from the title so a shelf shows the whole route. Placeholder style
> version t4 re-renders cached covers. Later chapters: each chapter lives in
> its own file (`chapterTwo.ts` and on), registered in `chapters.ts` and
> counted on the server by `CHAPTERS_WRITTEN`; see "Chapters written" below.
> All ten chapters are written (750 scene records, all twelve neighborhoods).
> Past the last night the story holds on its final scene. Cover backdrops
> still paint only the first three places.

**Audience:** Art · Member UI · Backend
**Related:** [settings-modules.md](../admin/settings-modules.md) (Onei scene direction) · [theme-art-direction.md](theme-art-direction.md) · [current-backlog.md](current-backlog.md)

## What exists

- **Onei** is the Oneirodex mark: an abyssal crab titan with a domed shell,
  three crest spikes and two great claws, drawn in
  `oneirodex/static/newstyle/oneirodex_mark.svg` and redrawn in Pillow for
  placeholder covers.
- The **startup terminal** already tells a fragment of story: Onei stirs
  "beneath the black-water stone", lifts the **launch gate** when the server
  is ready, and waits at the gate with field notes when startup fails.
- The **scene direction** asks for a recurring place and a job: in chapter one
  Onei keeps a lantern route through a night city; a missing lamp changes the
  route; a restored lamp stays lit. Target scale is about 3,000 scene records
  (12 neighborhoods x 10 chapters x 25 beats), with lighting and weather as
  separate variations, and matching cover backdrops where they fit.

## Story bible (draft)

**Premise.** Every game in the household is a dream the city keeps. At night
the dreams need light to be found again, so the lamps of the city mark where
each one sleeps. Onei, too large to live among the streets, rises from the
harbor each evening and walks the lantern route, tending lamps from the
rooftops with the tips of its claws. It is gentle, slow and careful. It never
steps on a street, only on the stone causeways built for it long ago.

**Rules of the world.**

1. Onei is always the same size: taller than the houses, shorter than the
   observatory. The camera never shows its whole body in close scenes.
2. Onei never speaks. It shows intent through its claws, the glow of its crest
   and the lamps.
3. Lamps are the world's memory. A lit lamp stays lit in every later scene
   until the story says otherwise.
4. The route changes only for a reason the player can see: a dark lamp, a
   flooded causeway, a new street.
5. Nothing bad happens to the residents. Tension comes from darkness, weather
   and lost things, not danger.

**Recurring residents** (small, simple silhouettes):

- **The Tram Keeper**, who runs the last night tram and rings a bell when Onei
  passes.
- **Wick**, a child who leaves paper notes on lamp posts for Onei to find.
- **The Moth Courier**, a cloud of moths that carries light between lamps
  when Onei cannot reach.

**Neighborhoods** (twelve, so the geography is learnable; the first three
form chapter one):

| # | Neighborhood | Landmark | Lamp role |
|---|---|---|---|
| 1 | Black-water Harbor | The stone where Onei sleeps | Start of the route |
| 2 | Launch Gate | The great gate from the startup screen | Opens the city each night |
| 3 | Archive Steps | Stairs of shelved boxes | Lamps for older games |
| 4 | Arcade Row | Neon cabinets, shuttered by day | Lamps that flicker in colors |
| 5 | Tram Yard | The last tram's depot | The Tram Keeper's home |
| 6 | Moss Market | Covered stalls under fern roofs | Lamps grown, not built |
| 7 | Observatory Hill | The one thing taller than Onei | View of the whole route |
| 8 | Tidal Library | Reading rooms that flood at high tide | Lamps on floating shelves |
| 9 | Paper Docks | Folded boats and Wick's notes | Messages arrive here |
| 10 | Signal Grove | Radio masts in a pine wood | Lamps that hum |
| 11 | Orchard Roofs | Fruit trees on rooftops | Lamps hung like fruit |
| 12 | Quiet Lighthouse | End of the causeway | Last lamp of the route |

**Chapter one: The Missing Lamp.** Onei wakes, lifts the gate, and walks the
first three neighborhoods. The top lamp on Archive Steps is dark, so the route
bends around it and Wick's notes start appearing. Over the chapter the moths
carry a spark to the dark lamp, Onei relights it, and the route straightens.
That lamp stays lit for the rest of the story.

Chapters two to ten each open one or two neighborhoods and leave one lasting
change behind (a new causeway, a repaired tram line, a lamp in a new color).

## Chapters written

Each chapter is 25 nights over three places: one at dusk, one in deep night,
one before dawn. Dark lamps and lasting changes (marks) are counted in nights
across the whole story, so they carry into every later chapter. On the
server, a household finishes a chapter after 25 nights (fewer with
milestones reached during it); the next written chapter then opens on the
day the household first sees it, one chapter per read, so nobody skips a
chapter that was released while they waited.

| # | Title | Places (dusk, night, before dawn) | Dark lamps | Lasting change |
|---|---|---|---|---|
| 1 | The Missing Lamp | Harbor, Launch Gate, Archive Steps | Top step lamp until night 19 | The relit lamp |
| 2 | Colors on Arcade Row | Launch Gate, Arcade Row, Archive Steps | Two shuttered Row lamps, until nights 10 and 17 | The Row's lamps burn steady in colors; Wick's colored glass in a gate lamp from night 21 |
| 3 | The Last Tram | Launch Gate, Tram Yard, Arcade Row | Two yard lamps on the fallen wire, until night 15 | The mended wire in the yard and the tram running; a new wire over the gate from night 21 |
| 4 | Lamps That Grow | Tram Yard, Moss Market, Black-water Harbor | The market's bare bed, until night 14 | A lamp grown from the market's seed beside the harbor stone (seedling from night 9, lit from night 21) |
| 5 | The View from the Hill | Moss Market, Observatory Hill, Archive Steps | The great lamp on the dome, until night 16 | The great lamp, also seen as a small far light from every other place; the dark far lighthouse is first seen |
| 6 | High Tide | Observatory Hill, Tidal Library, Black-water Harbor | Two drifted shelf lamps, until nights 11 and 18 | A raised causeway at the Tidal Library from night 18 |
| 7 | Paper Boats | Tidal Library, Paper Docks, Launch Gate | Two torn paper lanterns, until nights 9 and 16 | A garland of tiny lanterns across the docks from night 21; notes from someone at the dark lighthouse |
| 8 | The Humming Wood | Paper Docks, Signal Grove, Tram Yard | The silent mast's lamp, until night 14 | The grove sings in tune with the tram bell; a small mast in the Tram Yard from night 20 sends the tune out to sea |
| 9 | Fruit of Light | Signal Grove, Orchard Roofs, Moss Market | Two green fruit lamps, until nights 10 and 17 | A stall of light-fruit at Moss Market from night 20, kept for the walk to the lighthouse |
| 10 | The Quiet Lighthouse | Orchard Roofs, Quiet Lighthouse, Black-water Harbor | Three causeway lamps and the lantern room, until nights 5, 10, 15 and 20 | The lighthouse's beam, seen from every place; on the last night every lamp in the city is lit |

## Scene system

The scene sprite gives Onei a broad armored shell and prominent pincers for
working the lantern route. Its lit three-point crest and small fanged grin
carry over from the mark.

A **scene record** is data, not a picture: location, beat, Onei's pose and
position, resident props, which lamps are lit, and a caption. Lighting (dusk,
night, before dawn) and weather (clear, rain, fog, snow) are variations applied
on top, so they do not count toward the 3,000.

A scene is rendered by layering: the neighborhood's background plate, the
route and lamps (lit state from the world record), Onei, residents and props,
then the lighting and weather pass. Twelve plates and a modest sprite set can
then produce thousands of distinct, consistent scenes.

## The show (idle screen)

The idle screen does not hold one scene: it plays a show, in
`frontend/member-app/src/onei/show/`, loaded only when the screen goes idle.
The still scenes above remain for empty pages, and for the idle screen where a
browser cannot draw a canvas.

- `director.ts` decides what plays: tonight's three story scenes in turn,
  starting with the one for this part of the night, and between them a visit
  to another place the story has opened. In a story scene Onei lights the
  lamps one by one (a lamp the story keeps dark will not take) and the
  scene's residents turn up. Every visit adds one or two routines.
- `routines.ts` holds the routines, with the ones that need water in
  `waterside.ts` and the business they share (tending a lamp, the tram) in
  `moves.ts`. Each is a generator that reads like stage directions and says
  where and in which weather it fits. They are drawn from a shuffled bag, so
  none repeats until the others that fit have played; those marked `rare`
  come up about one time in eight. To add one, write the generator and list
  it in `ROUTINES`; the tests then play it in every place it fits.
- `stage.ts` is the state and the verbs (walk, pose, reach, grab, carry,
  look, toss), with no drawing, so the show runs in tests without a browser.
- `rig.ts` is Onei's skeleton: where the body, elbows and claw tips are for
  the current pose. Drawing and stage directions use the same numbers, so
  what a claw carries is really in it. `pose` places a claw relative to the
  body, `reach` and `grab` at a spot in the world.
- `cat.ts` poses the cat by numbers. Every pose melts into the next, so to
  add one, give its numbers and set `cat.pose`.
- `crab.ts` draws Onei, `folk.ts` Wick, the cat, the gull and the small crab,
  `actors.ts` the props and the tram, `scenery.ts` the places, and
  `painter.ts` puts it together on a canvas, with colors from the theme
  tokens. Scenery is painted once per visit; on a slow machine the canvas
  drops resolution to keep moving.

Rules that keep it looking right: nothing pops in or out (scale it, or bring
it from behind the shell), nothing covers the eyes while Onei holds it, a
claw never jumps to a new angle, and everything stays within 120 units of
Onei, which is what a narrow screen shows.

## Decisions for the owner

1. **Where scenes appear first.**
   (a) An idle screen (the app shows the city after a few minutes untouched,
   and in Big Picture between selections).
   (b) Empty states and loading panels (empty library, no results, first run).
   (c) Backdrops behind placeholder covers.
   (d) A dedicated "City" page.
   **Recommend (a) and (b) first**, then (c) once the plates exist. A dedicated
   page invites "what is this for?"; ambient placement keeps it a delight.
2. **Onei's scale and manner.** (a) Giant gentle titan, as above, consistent
   with the mark and startup art. (b) A small companion-sized Onei that walks
   the streets. **Recommend (a).**
3. **How the art is made.** (a) Code-drawn vector layers in the same geometry
   language as the mark, recolored by theme tokens. (b) Hand-painted raster
   plates (commissioned or drawn), with vector sprites on top. (c) A mix:
   painted plates for the 12 neighborhoods, vector for everything that moves.
   **Recommend (a) to start**: it matches the existing mark and placeholder
   pipeline, follows all ten themes, and keeps files small. Move to (c) if
   the plates feel too flat.
4. **What moves the story forward.** (a) The clock only: a beat per real night,
   paced like a visit-by-clock game. (b) Household activity: new games scanned
   light new lamps, playtime and milestones open chapters. (c) Both: the clock
   drives the nightly routine, household milestones make the lasting changes.
   **Recommend (c).** It ties the city to the library ("every game is a lamp")
   while still giving a reason to look on quiet days.
5. **Whose world it is.** (a) One city per household, shared by all members.
   (b) One city per member. **Recommend (a):** it is cheaper to store and makes
   lit lamps a shared household memory.
6. **First build size.** (a) Chapter one only: three neighborhoods, about 75
   beats. (b) The full 3,000-record plan. **Recommend (a)** to prove the
   layering, persistence and placement before scaling.

## Phases (after decisions)

1. Story bible sign-off and three neighborhood plates, Onei poses and lamp
   sprites; scene record schema and a renderer for one panel size.
2. World state per household (lit lamps, chapter), chapter one beats, idle
   screen and empty-state placement.
3. Lighting and weather passes; theme recoloring checked across all themes.
4. Cover backdrops; then the next chapters in batches.

## Guardrails

- Scenes are decoration: they never block a page, delay loading or carry
  controls. Reduced motion shows a still frame on pages, and a calmer show on
  the idle screen (no shaking, flicker, fast weather or sweeping changes),
  which only plays when nobody is using the page and ends on any input.
- Captions are short and optional; screen readers get one line per scene.
- No scene depicts a real game's characters or art.
