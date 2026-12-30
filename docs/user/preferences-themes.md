# Preferences & themes

> **Doc status:** Active

> 🎬 Watch (narrated): [themes, rooms, icons & fonts](../media/video/howto/howto-preferences.mp4) — [all how-to videos, with transcripts](../media/video/howto/README.md)

## Open preferences

From the member SPA **Account** menu → **Preferences**, or Ctrl/Cmd+K → Preferences. The member and admin SPAs share the same React dialog and validated preferences API. Changes save to your user profile and reload the page so server-provided theme styles and shell settings refresh.

Preferences is organized into **Library**, **Look & density**, **Play in browser** (when enabled), **Game language**, and **Install this library** (when supported). Sections remember which ones you folded. Theme and icon choices preview in the current shell; closing without saving restores the previous look.

## Language

**Preferences → Language** changes the wording, dates and numbers on every page. Pick a language, then a regional version where there is one, such as Mexican or European Spanish, or American or British English. Until you pick one, you get the default your admin set. Before you sign in, the sign-in page has the same choice.

Text that has no translation yet is shown in English. Game titles and descriptions stay in the language they came in. **Game language** is a separate setting: it says which language you like your games in.

## Color theme presets

In **Look → Themes**, compact cards show each theme's preview, name and description.

- Pick a preset from the **room-card picker** in Preferences — Mosslight, Afterglow Arcade, Graphite Studio, Signal Room, Tape Deck, Deep Space Media, Tideglass Observatory, Daybreak Loft (light), Blackout (true black, for OLED screens), Beacon (status colours that stay apart for colour-blind eyes), Winter Hearth or Lantern Night. **Ctrl/Cmd+K → Change theme** opens the picker from any page. Each card previews the room, avatar, icons and cover frames. Uploaded packs appear under **Installed**. Preferences is the only theme picker. Admins also get **Reset Default Themes** under Look & density (same action as Admin → Themes) after a deploy that changes theme CSS.
- A theme is a **room**, not a solid colour. Member and admin chrome share atmosphere with browser-play rooms (`html[data-era]`), while each design has its own palette, geometry, icon pack, and material feel.
- **Default (system)** is the built-in theme id `default` (saved explicitly — not `None`). It opens dark with a green accent and an aurora night room, including when your operating system uses light mode.
- The unreleased [library room benchmark](library-room-games.md) adds a temporary **Visit room** selector. Visiting a room does not save a different account theme; **Follow my theme** returns to the normal room selection.
- The twelve designs vary accent, surfaces, glass/CRT, typography, spacing, geometry and icon style. Ask an admin to **Reset Default Themes** after a deploy so the library volume receives the current designs. Old shipped presets are retired; uploaded themes are kept and old saved selections map to a replacement.
- Picking a room card also selects that preset’s paired icon pack (still changeable before Save). The live preview repaints the accent **and** switches the room scenery before you save.
- Selecting a theme or icon pack previews it in the current page. **Cancel**, Escape, or closing Preferences without saving restores the saved theme and icon pack; **Save changes** keeps the selection and reloads the app.
- Only the selected theme card has an accent border and a checkmark.
- The Oneirodex icon in your browser tab uses the current theme’s accent color. It follows theme previews and returns to the saved color when you cancel.
- The chosen theme applies on the **next page load** — stylesheets, tile frames, **stock avatars**, and **placeholder covers** follow it. Games without covers show their title in the theme's lettering and artwork, cached separately for each theme. Eight new stock avatars — fox, robot, owl, cat, astronaut, ghost, frog and knight — have drawings for each theme. An avatar you uploaded yourself is your picture and is never recoloured.
- If cards do nothing, accents look wrong, rooms stay flat, or presets still look accent-only, the library volume may have stale theme files — ask an admin to **Reset Default Themes** after a rebuild.

> **Fixed:** themes used to appear not to save at all — the page came back with
> the previous theme's colours however many times you picked a new one. The
> preference was saving correctly; the stylesheet links were being cached per
> server process, so a restart was the only thing that ever changed them. See
> [troubleshooting](troubleshooting.md#a-new-theme-doesnt-appear-after-reload).

## Day, night and seasonal themes

Below the theme cards, **Day, night and seasons** lets this device change its theme by itself. The setting stays in this browser, so a TV and a laptop can differ, and your saved theme is untouched.

- **With this device's light or dark setting** shows the day theme while the device is in light mode and the night theme in dark mode.
- **At set times** changes at the two times you choose, by the device's own clock.
- **Use Lantern Night in October and Winter Hearth from December 1 to January 6** shows Lantern Night from October 1 to November 1. A seasonal theme comes before the day and night themes, and works on its own too.
- The page changes colour while it is open. Avatars and placeholder covers follow on the next page load. Your icon pack stays as you set it.

## Icon packs (independent of color)

- Preferences → **Icon pack**: Outline, Filled, Duotone, Pixel, Soft, Mono block, Sprout, Hairline, Dial, Bubble, Orbit and Engraved.
- Outline is the default stroke set. Drawing packs supply 17 shared icons, including the download/downloads alias. Other shared icons keep their standard outline shape. Preferences chips preview the five primary-rail drawings.
- Sprout, Hairline, Dial, and Orbit use their own glyph treatments without decorative marks around the icons.
- Packs use `currentColor`, so they work with **any** color theme (e.g. Mosslight + Pixel). Presets pair with Sprout (Mosslight), Pixel (Afterglow), Hairline (Graphite), Dial (Signal), Bubble (Tape Deck), Orbit (Deep Space) and Engraved (Tideglass).
- A preset can also set the icon *silhouette* — stroke weight, corner style, and whether glyphs are outlined or solid. A glyph drawn as a solid shape (the Favorites heart, the play triangle) stays visible under the outline presets rather than being erased by them.

## Fonts

- Preferences → **Font** picks the typeface used across the UI, independently of
  your color theme and icon pack.
- Faces are chosen to evoke an era rather than imitate a brand: an 8-bit pixel
  face, a compact handheld face, an arcade face, a 32-bit/disc face, and a CRT
  terminal face — plus **Theme font**, the default. The default theme uses IBM
  Plex Sans, with IBM Plex Mono for paths and codes; other themes use their own
  lettering.
- Emulator and library surfaces can pick an era-appropriate face per system
  automatically (a Game Boy title gets the compact pixel face, a PS1 title the
  disc-era one).

- **Every listed face ships with Oneirodex.** The open-licence (OFL 1.1) faces
  are bundled in the release and copied into place on every server start — no
  download, no admin step, and nothing to do on an air-gapped install. If the
  picker ever shows *not installed*, that is a genuine file problem on the
  server, not the normal state.

> **What is *not* bundled:** console manufacturers' own typefaces. Those are
> trademarked and not licensed for redistribution. The bundled faces evoke each
> era rather than imitating a brand. An admin can still drop a licensed font in
> and have it offered alongside — [theme-fonts-and-images.md](../admin/theme-fonts-and-images.md).

## Your own touches

Under **Look & density**, these sit on top of whichever theme you use. They stay when you change theme, follow your account to your other devices, and also apply in the admin pages. Each change shows at once; closing without saving puts the old look back.

- **Accent color**: any colour in place of the theme's own. If it would be hard to read on this theme, a note says so. **Use the theme's accent** goes back.
- **Text size**: Standard, Large, Larger or Largest. Buttons and icons grow with the text.
- **Spacing**: Standard, Compact or Roomy.
- **Motion**: follow the device's own setting, or always use less motion.
- **Side menu size**: Standard (212 px wide), Small or Large. **Side menu on this device** picks icons and names or icons only, and stays in this browser.
- **Panel titles**: shown, shown when you point at a panel, or hidden. Screen readers always read them.

## Tile size

- Preference: continuous **0–100% slider** (TopNav) — changes save automatically to the same validated preferences API used by the dialog; legacy S/M/L/XL values still load and map onto the scale.
- Affects Library / Favorites / Discover shelves; denser gaps on smaller sizes; grid re-measures with a short debounce so dragging feels smooth instead of snapping between sizes. Range is about **120–400px** (0–100%). **Grid** and **Rows** use that size too — Grid is genre shelves, Rows is a scaling title list, not a denser wrap.
- **Everything on a tile scales with it** — the corner controls (menu, favourite, play status), the badges, the platform chip and the Preview pill all derive their size from the tile, so a 120% tile and a 30% tile read the same way rather than one being all chrome.
- Hovering a tile grows it **25%** equally around its resting box (a transform, so the grid does not reflow), from the tile's own centre — including the first and last tile in a Discover row, which used to grow sideways out of the row edge. There is no accent glow on the enlarge.
- **Show titles under tiles** sits directly under the slider here (it was a checkbox on the top bar). Off gives you the covers alone and a shorter tile; the Discover shelves and the catalog grid both re-derive their height from it.

## Items per page

- Preference: **items per page** for Library, Favorites, and similar browse grids. New accounts start at **50** until they choose another value.
- Allowed values: **20 / 50 / 100 / 200 / 300 / 400 / 500 / 1000** (API allowlist; other values are rejected).

## Preferred game language

- Preference: **Preferred game language** (BCP-47, default `en-US`).
- Separate from UI locale (`en` / `es`). Used for ROM language chips and translation-patch prompts on game details.
- Details: [translation-patches.md](translation-patches.md).

## Onei's night city when idle

After five minutes without a touch, key or mouse move, the member app plays Onei's show. Onei walks the lantern route, lights the lamps and gets up to small routines on the way: fishing, a nap, tea with the Tram Keeper, rescuing a cat, flying a kite with Wick. The scene changes about every minute, the order is new each time, and a few things happen only rarely or on certain days. Tonight's three story scenes come round in between.

Any key, tap or mouse move brings the page back; that first press only wakes the screen, so it never clicks anything. The night is shared by everyone in the household and moves forward one night a day, plus one for each household milestone (the first game, ten games, the first play and so on); new places join the show as the story opens them. It stays away on Trailers, VR and Chat and while a video or song plays.

In Preferences, **Play it now** starts the show without the wait. **When this device sits idle** chooses what appears: Onei's night city, **pictures of my games**, or nothing. Pictures are the wide art and screenshots of games in your own library, one every 12 seconds, and this choice also works in Big Picture. It is kept in that browser. If your system asks for reduced motion, the show plays a calmer version without shaking, flicker or fast weather.

## Menu sounds and game music

Both are off until you turn them on in Preferences, and both are kept per device, so a TV and a laptop can differ.

- **Menu sounds on this device:** a short tick when you press something. Pick Soft, Glass, Arcade or Wood, or let the set follow your theme. Big Picture also ticks as you move.
- **Play a game's own soundtrack softly:** on a game's page, and in Big Picture after you rest on a game for two seconds. It uses soundtrack files found in the game's folder. It stays silent while the music player is playing and fades out when a video with sound starts or you leave the tab.
- **How loud** sets both. Game music never goes above half of full volume.

## Tips

- A theme or icon-pack change takes effect on a normal reload. Hard-refreshing used to be necessary and no longer is — if it makes a difference for you, that is worth reporting rather than repeating.
- Admin theme install is separate from your personal preset — see [themes-reset.md](../admin/themes-reset.md).
- If account/prefs chrome looks stale after deploy (`od-account.css` / `modal-components` on the library volume), ask an admin for **Reset Default Themes**.
- Icon packs install on app boot; they are not wiped by Reset Default Themes.
- **Loading icons (admin):** household spinner mode — rotate catalogue or lock to one id (Admin → Themes → Loading icons). Members/SPA read `GET /api/loading-icon`. Motifs appear on Auto Scan browse + `PageStatus` loads. Admin: [themes-reset.md](../admin/themes-reset.md#loading-icons-admin).
- Social / voice / Report issue: [social-and-voice.md](social-and-voice.md) · [faq.md](faq.md).
