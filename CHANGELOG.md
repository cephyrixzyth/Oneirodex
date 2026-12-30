# Changelog

All notable changes to Oneirodex are documented in this file. Historical entries keep the former public string GameTheca where the first rewrite left it; do not restore git history.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Choose your language.** Oneirodex comes in twelve languages: English, Spanish, French, German, Italian, Portuguese, Dutch, Polish, Russian, Japanese, Korean and Chinese. Regional versions sit on top: American and British English, Spanish for Spain and Mexico, French for France and Canada, German for Germany and Switzerland, Portuguese for Brazil and Portugal, and Simplified and Traditional Chinese. Pick yours under **Preferences > Language**, or on the sign-in page before you sign in. Dates and numbers follow.
- Admins set the language new people start with under **Server > Default language**, or let it match each visitor's browser. American English is the default. Longer texts are machine translated, and anything without a good translation stays in English.

### Changed

- The desktop companion applies translation patches itself: IPS, BPS, UPS, PPF and xdelta, with no other program. Flips and `FLIPS_PATH` are no longer used.
- Voice and screen sharing work without LiveKit. Members join a voice channel, a game party or the household lobby and talk from browser to browser; a bar on every page mutes, shares the screen and leaves. No container, keys or extra ports are needed: remove the `livekit` service, its ports and the `LIVEKIT_*` variables. `ENABLE_VOICE` replaces `ENABLE_LIVEKIT`; if your `.env` still says `ENABLE_LIVEKIT=false`, voice stays off until you set `ENABLE_VOICE=true`. The microphone needs an HTTPS address, and members outside your home network need `WEBRTC_ICE_SERVERS`.
- The side menu is wider and easier to read: 212 px with larger names and even rows, 62 px as icons only, and full-size rows in the phone drawer. Small and Large in Preferences still change it.
- Fields and the buttons beside them are the same height and sit on one line across the member and admin pages, and stacked panels keep a gap. The buttons on a game's page share one size, and the rating has its own line.
- Wording matches across pages: button names and headings use one style, spelling is American throughout, and the Collections page says collection where it said shelf.
- Admin pages carry the name of the menu entry that opens them, such as **People**, **Activity** and **Stores**. **Find tools** still finds them by their old names.
- The main save button is the highlighted one on the admin settings pages and the report form. **Identify game** highlights **Search all sources**, and the single sources beside it are plain buttons.
- The arcade is lighter for a headset: a hall takes about a third fewer drawing steps, and the game room, hands and figures take fewer too. **Low** graphics use fewer lamps, and a headset that was too slow once starts on **Low** the next time when graphics are on **Automatic**.
- Friends in one arcade look different from each other from the start, also when nobody picked a color.
- The idle screen's show is redrawn and better acted. Onei, Wick, the cat, the gull and the small crab have new designs, and faces and claws move smoothly from one pose to the next. The cat stretches out when it jumps, lands on Onei's claw, then on the shell, and only there curls up. All 22 routines are reworked: Onei casts a real line, juggles properly, turns the pages of the book, and Wick rows a boat where the street is water.
- The download page for the desktop apps sends Mac users to the release page. Mac files are no longer built on GitHub, so they can come later than the others.

### Fixed

- **Add to collection** on a game's page opened a list that could not be seen, because it was cut off at the edge of its row.
- On a phone, the tabs on a game's page ran underneath the panel's fold and hide buttons.
- A second friend who pressed **Play as player two** took the place from the one who had it. Now they ask, and the one who plays decides.
- Several friends who watch the same machine, or are called by the host, no longer stand inside each other.
- With **Guests finish their game before I play** you wait beside the guest, not inside them, and step up to the machine when they are done.
- The A to Z letters above the catalog are centered on wide screens instead of sitting to the left.
- The icon in the browser tab is no longer squeezed to half its width in Firefox.

## [1.10.0] - 2026-12-29

The biggest update so far: an arcade you can walk through, alone or with friends, and many new ways to play, plan, collect and look after a library.

**After updating:** the database updates itself on the first start; make a backup first, as before any update. Everything that is off by default stays off until you set its variable:

| To turn on | Set |
|---|---|
| Apps on a handheld | `ENABLE_HANDHELD_APPS=true` |
| Play together from a link | `ENABLE_PLAY_LINKS=true` |
| Web page and Flash games | `ENABLE_WEB_GAMES=true` |
| World records | `ENABLE_SPEEDRUN_RECORDS=true` |
| Barcode lookup in a public list | `ENABLE_BARCODE_LOOKUP=true` |
| Game Pass and EA Play marks on the wishlist | `ENABLE_SUBSCRIPTION_CHECK=true` |
| GOG installer copies | `ENABLE_GOG_COPIES=true` and a folder at `/gog-copies` |
| Installing plugins | `ENABLE_PLUGIN_HOOKS=true` and `ENABLE_PLUGIN_INSTALL=true` |
| Captures | a folder at `/captures` |
| Shelf for Jellyfin, Emby or Kodi | an empty, writable folder at `/media-shelf` |
| Game server panel | `GAME_SERVER_PANEL_URL` and `GAME_SERVER_PANEL_KEY` |

On Unraid, edit the container and use "Add another Path, Port, Variable, Label or Device". With Compose, put them in `.env`.

**Not tried on the real thing yet:** VR headsets, phones and TVs, handheld apps, and most of the outside services were tested with simulators and stand-ins only. Please report what does not work.

### Added

#### The arcade

- **Arcade**: a room of cabinets you walk up to and play, on a screen, a phone or in a VR headset. Drop a coin in the slot, use the stick and buttons, and your place and high scores are kept. Arcade and Neo Geo sets now play in the browser, here and from the game page.
- **Your own arcade.** Build rooms on several floors, choose which cabinet stands where, and give each its games (up to twelve), shape, paint, sign, picture, controls and your own art, clip and sound. Rooms can fill themselves with new games. The arcade has a lobby with a practice machine, doors between rooms, demo pictures on machines nobody plays, room sound, automatic graphics and a check that says why a cabinet does not work. Guide: `docs/user/arcade.md`.
- **Living rooms in the arcade.** Consoles, TVs, shelves with your games, handhelds and furniture that you pick up, stack, throw and plug together, with several consoles on at once. Read a game's manual in the room, hang posters, use your own wallpaper, and keep copies of rooms to go back to. In a headset you see your hands, and bare hands work where the headset follows them.
- **A game room in the arcade.** Bowling, skeeball, basketball, darts, air hockey, whack a mole, a punching machine and two shooters of our own for one or two guns, on a screen or with your hands in a headset. Best scores and sixteen achievements are kept and hang on the wall.
- **Light guns in the arcade.** Plug a Zapper, Super Scope, Menacer, Justifier, Light Phaser or GunCon into the games made for them and aim with the mouse, a finger or a headset controller, with recoil, vibration, reloading beside the screen and an aim adjustment.
- **Friends in the arcade.** Open your arcade and up to five others walk in, in a headset or on a screen. You see each other as figures with a color and a hat, hear voices from where people stand, watch each other's games on the machine itself, and play along as player two or take turns. The host can invite, lock the door, silence or remove somebody, call everybody and connect everybody again. Pictures and voices go straight from browser to browser. For friends outside your home, an admin can set `ARCADE_ICE_SERVERS`.
- **More rooms and more life in the arcade.** A cinema with tapes of your own clips and subtitles, a bar with a jukebox, and a VIP room. TVs have channels from your clips and captures and can show a window of your computer, boom boxes play cassettes with your music or a game's soundtrack, and a guitar and a drum machine can be played. Friends see and hear all of it too. Lobbies have windows with the real time of day and season, stairs between floors, decorations for holidays and small things to find; guests walk around and play. Take photos and hang them up, light up dark corners with a flashlight, and put up to four cabinets into your real room with a headset that can show it.
- **Your own cabinets in 3D.** Use your own `.glb` model with a picture or color for each part, or open a cabinet pack (a ZIP with a `description.yaml`). Keep single cabinets, share cabinets and rooms with other members of the server, and copy theirs. Rooms can have rules, such as red lights when a coin drops. Admins can limit clips and storage with `ARCADE_CLIP_MAX_MB` and `ARCADE_FILES_MAX_GB`.

#### Playing in the browser

- Browser games keep your place every 2 minutes in all three players, with a small picture of the screen. Discover shows them under Continue in the browser.
- Clips from the browser player: record picture and sound, or keep the last half minute, and keep a clip with the game when the captures folder is writable.
- Slow and fast play from a quarter to five times the speed, and an option for less button delay on light systems, in the browser player.
- Translate the text on a browser game's screen, using a model in your own Ollama that can read pictures. Off until an admin names one.
- **Second screen**: a phone or tablet beside you follows the game you play and shows its manual, maps, notes, achievements and scores.
- **Play together from a link**: friends see and hear your browser game and play as player 2, 3 or 4, from their own browser and without an account. A phone can be the gamepad. Off until `ENABLE_PLAY_LINKS=true` is set.
- **Web page and Flash games** from the PC, Mac and Other libraries play in the browser, in a sandbox, and keep their saves in your account. Off until `ENABLE_WEB_GAMES=true` is set.
- Use a save in another emulator: a battery save can be downloaded in the form another emulator or a flash cartridge reads, and a file from one can become your cloud save. It covers Nintendo 64, DS, Game Boy Advance, Game Boy and PlayStation. The original is always kept.
- Captures: point Oneirodex at a folder of screenshots and clips, and each one is matched to its game and play session. Members see their own and the shared ones on the Captures page and on the game's page, and can share or correct them. The folder is only read.
- **Guest mode**: lend your browser with a PIN. A guest can look around and play, and nothing else.
- **Show what you play** on a stream, on the sign of a cabinet or on a small display, with an address you can take back (Ways to play).

#### Playing together

- **Game nights**: pick a date, invite people, vote on what to play, and get a reminder before it starts. Your nights can be added to a phone or desktop calendar.
- Game nights keep a list of what to bring and split shared costs among those who come.
- **Pick a game**: say who is playing, and everyone answers yes or no to games from the library until you agree. It works on each person's phone or by passing one device around.
- **Tournaments**: knockouts, double knockouts and leagues between the people here, also with players who have no account.
- **Scores and runs** on a game's page: household boards for points, times and fewest, a timer with splits, and challenge runs with rules of your own.
- The world's fastest times below the household's own on a game's page. Off until `ENABLE_SPEEDRUN_RECORDS=true` is set.
- **Play-alongs**: play one game at the same time. What people write about a part stays hidden until you have finished it too.
- **Board games**: the ones in the house, what fits tonight by players and time, who played and who won. Lists from a CSV file or a BoardGameGeek export can be brought in.

#### Families and alerts

- **Family**: minutes a day and a bedtime for each child account. Browser games warn before the end and then pause, children can ask for more time, and admins get a summary every Monday.
- Alerts on a phone or computer, also while Oneirodex is closed. Off until you turn them on under Notifications, Preferences, on each device. They need a secure (https) address.
- **Private games**: keep a game out of what other people see of you.
- Content warnings: choose topics such as violence or gambling, and a game's page warns you about them. The topics come from age rating boards and Steam.

#### Your own play

- **Up next**: your own ordered list of games to play, also on Discover and in Big Picture.
- **Goals**: finish games, play a number of hours or finish one game by a date. They fill in as you play.
- Things you do again every day or week, such as a daily reward, with how long you kept them up (Goals).
- Notes and a checklist for each game, private unless you share them with the household.
- Achievements show which ones can be missed for good, and what friends who share their activity have earned.
- **Name that game**: describe a game you half remember and see which ones in the library fit, and why.
- A picture of your month or year to save and share.
- A picture of the covers you played, bigger the longer you played them (Playtime).
- Hours played elsewhere: read them from a CSV file on the Playtime page. A newer file replaces the older hours, and they can be taken out again.
- What you spent inside a game, and what an hour of it cost you. Only you see it.

#### Collecting

- **Scan boxes** (Shelf): add boxed games by barcode, with a scanner, the camera or a photo. Barcodes are remembered for the household. Asking a public barcode list is possible with `ENABLE_BARCODE_LOOKUP`, off by default.
- Copies can have photos, separate grades for game, box and manual, a grading company and certificate, and fields of your own. Games that are not in the library can be on the shelf too.
- What a copy was worth is kept over time and drawn as a line, with links to a price guide and to finished eBay sales.
- **Swap list** (Shelf): show others which copies you would swap, and ask for theirs.
- Print the shelf as cards, with a code on each that opens the game.
- Tap or scan to play: a code or NFC tag for a box or card opens or starts the game.
- Bring a collection kept in a spreadsheet onto the Shelf. You see every row before it is saved.

#### Look and big screen

- Preferences, Look & density: your own accent colour, text size, spacing, motion, side menu size and panel titles, on top of any theme. They follow your account and apply in the admin pages too.
- Discover's rows and the sections of a game's page are panels: move, narrow, fold or hide them, or open one in its own window. Default, One column and Two columns are ready to use, next to layouts you save yourself.
- Big Picture has three more looks besides its shelves: Spotlight, Wheel and Cover wall. Change it under Guide › Look; each screen remembers its own.
- Big Picture can sort and filter with the controller, and send a friend a ready-made reply without typing (Guide). The replies are also in Chat, where you can change them.
- Big Picture can say the names of what you move to. Off until you turn it on.
- Menu sounds in four styles, and a game's own soundtrack played softly on its page and in Big Picture. Both are off until you turn them on, on each device.
- Pictures from your own library when a device sits idle, also in Big Picture. Choose it in Preferences.
- **Arrange my room**: place figures of finished games, covers and furniture in the 3D library room, and visit a friend's room when they open it to you.
- Turn on the gaming PC or the TV from Ways to play or Big Picture, by Wake-on-LAN or through Home Assistant.

#### Library, reading and music

- **Library care**: a page for games that may leave. An admin's clean-up rule lists games nobody has played for a long time, everyone can keep the ones they want, and an admin deletes the rest one by one. Nothing is deleted automatically.
- **When this, then that**: rules that put new, updated or finished games in a collection or tell people about them.
- Filter the catalog by what a game contains and by its accessibility options, such as subtitles, text size or adjustable difficulty. Games already in the library fetch theirs under Library tools, Accessibility options and Age ratings.
- Saved filters can ask for your favorites, your play status, how many can play, and games that play in the browser.
- Show a saved filter in your own menu, under My views.
- Lock a game's details so scans leave them alone, see who or what changed them, and put an old one back (game page, History, for librarians).
- Walkthroughs can be EPUB books and CBZ comics or scanned manuals. The reader has bookmarks, letter sizes and page turning with keys or a controller.
- Soundtracks play **music in a console's own format** (NSF, SPC, VGM, GBS and more) and tracker modules.
- Download the library as a spreadsheet, or as RetroArch playlists for another device (Systems, Export packs).

#### Wishlist and requests

- Requests can name a system. Admins can approve a member's or a system's requests automatically and limit how many each member sends in a week (Users & access, Request rules).
- The wishlist can say what Game Pass or EA Play already includes, and what is about to leave. Off until `ENABLE_SUBSCRIPTION_CHECK=true` is set; `SUBSCRIPTION_MARKET` chooses the country.
- The wishlist can look up Steam prices, discounts and demos for your open wishes when you ask it to.

#### Other devices and administration

- **Apps on a handheld**: apps made for a RomM server can sign in to Oneirodex, browse, download and keep battery saves in step. Off until `ENABLE_HANDHELD_APPS=true` is set; each device gets its own password under Account, Consoles.
- Handheld sync can fill a card up to a size you set, with your favorites and the best games of every system.
- The desktop companion says in plain words why a game does not start, and can clear cut-off installs and downloads no game uses.
- The library as a shelf in Jellyfin, Emby or Kodi: Oneirodex writes a folder of titles with covers and descriptions those programs can show (`MEDIA_SHELF_DIR`).
- GOG installer copies: an admin can keep the installers of games they bought on GOG on the server, for a chosen system and language, with owned add-ons and extras. Every file is checked against GOG's own checksum, a stopped copy goes on where it was, and a newer version is announced. It is off until `ENABLE_GOG_COPIES=true` is set.
- Event-hook plugins can be installed from the Plugins page, from a zip or a link. You see what is inside first, and a plugin stays off until you turn it on. It needs `ENABLE_PLUGIN_INSTALL=true`; without it nothing changes. Hooks can also be switched on and off there.
- Admins can start and stop game servers that run in a Pterodactyl or Pelican panel.
- The emulator release watch knows ten more emulators.

### Changed

- Your copies of a game stay on the shelf when the game leaves the library.

### Fixed

- The 3D rooms and the arcade could stay empty on the page in a Quest browser before and after entering VR.
- A game opens a second time in the EmulatorJS player instead of stopping with an error.
- The main browser player no longer takes the keyboard back while you type a save name or use its buttons by keyboard.
- `ENABLE_PLUGIN_HOOKS` in `.env` reaches the app when it is started with `docker-compose.yml`.

## [1.9.0] - 2026-12-28

**Please update soon:** this version fixes a privacy problem with PC saves uploaded by the companion. Updating is all that is needed; saves already on the server are covered and stay where they are.

**After updating:** themes rebuild themselves on the first start; no reset is needed. A theme you uploaded is left alone.

### Security

- PC saves uploaded by the companion are private to the member who made them.

### Added

- Preferences has a **Play it now** button for Onei's night city, so there is no need to wait five minutes to see it.
- Two themes. Daybreak Loft is a light theme, and Blackout is true black for OLED screens with coral accents. Both have their own room, covers, avatars and tile frames. The dark green theme stays the default.
- Three more themes. Beacon keeps its status colours apart for colour-blind eyes, Winter Hearth has snow and a lit fire, and Lantern Night has carved lanterns under a full moon.
- Preferences can switch between a day and a night theme, with the device's light or dark setting or at times you choose, and can bring out the seasonal themes in October and December. It is set per device, and the page changes without a reload.
- The menu can be hidden completely. Ctrl+Shift+\ hides or shows it, Ctrl+\ switches between icons with labels and icons only, and both are listed in Ctrl+K. The choice is remembered in this browser.
- Activity and Updates are made of panels, like the admin Health page. Drag a panel by its grip or move it with the arrow keys, change its width, collapse, pin or hide it.
- Layouts on every panel page: save arrangements by name, switch between them, export them to a file and import them on another device. Panel titles can be hidden until you point at the panel.
- Any panel or Health widget can be opened in its own window, for a second screen.
- A Search button in the top bar of both apps, and "Change theme" in Ctrl+K.
- The browser tab is named after the page, and after the game on a game's page, so several open tabs can be told apart.
- Automatic backups are set up on System › Server: every day or every week, the time, how many to keep, and the folder. They can include game saves, guides, profile pictures, chat files and custom emoji as well as the database. The `ONEIRODEX_AUTO_BACKUP`, `ONEIRODEX_BACKUP_KEEP` and `ONEIRODEX_BACKUP_DIR` variables are the defaults until settings are saved there.
- **Restore** on the Backups card puts a backup back the next time Oneirodex restarts. The current database is backed up first, and a backup that cannot be read changes nothing.
- Admins get a notification when an automatic backup fails, and the card says why.
- A scan measures games that have no size on record (games identified by hand in earlier versions were saved with size 0), up to 200 per scan.
- Library: an A to Z strip above Tile and Rows jumps to the first game with that letter.
- Game pages: similar games from your own library, a soft tint taken from the cover, and a play timer with "Log a past session" for play Oneirodex did not start.
- Playtime opens with your week in one sentence, compared with your usual week.
- Saved states can be given to a friend, who gets their own copy.
- Library and Favorites have two more views. Spines puts the games on shelves, spine out: click one to take its case off the shelf, click the case to open it on the manual and the disc or cartridge. Carousel fills the screen with covers on an arc over the game's own art, and plays its video when you stop. It works with the arrow keys, a wheel, a swipe or a controller.
- Game pages: "3D box" on the cover shows the case, which can be turned by dragging or with the arrow keys, and opened.
- Theme editor under Themes: pick a room and five colours, see text that would be hard to read, and take the suggested colour with one press. Eight palettes are ready to use, and a theme can be copied as one line of text for another server. Themes made there are rebuilt by themselves after an update.
- "What should I play?" on Discover: say how long you have and get games that fit, each with the reason.
- Playtime shows your habits: longest day and sitting, time of day, the decades your games come from, and your rarest RetroAchievement.
- Walkthroughs can be kept with a game as PDF, text or Markdown, and open where you stopped reading.
- Music: soundtracks found in games' folders, with mixes, your own playlists and a player that stays while you move around.
- "Will it run?" on a game's page compares your PC with the store's requirements.
- Download speed under System, Server: a limit for all downloads, another at certain hours, and slowing or pausing downloads while someone is playing.
- Shelf, a new page for what you own outside the library folder: every copy you recorded with lists of doubles, missing parts and an insurance total, and your consoles and other gear with serial numbers and receipts. Each list can be downloaded or printed.
- Series: which games of a series are in the library, which are missing and which are not out yet, with a button to wish for the missing ones. A game's page names its series.
- Spare keys: share leftover game keys with the household. Only the member who takes a key sees it.
- Copies can hold what they are worth today beside the price paid.
- Download lists that a modified Switch, PS3, PS Vita or PSP can read, made under Account, Consoles, with one address per console.
- Home Assistant sensors over MQTT: who is playing, whether a scan is running, and how many games and waiting requests there are.
- LanCache: with its log folder mounted, System, Server shows what the cache saved, and Steam games it has seen are marked.
- Two-factor sign-in. Turn it on under Account, Security, with any authenticator app; ten recovery codes cover a lost phone. An admin can clear it for a member, and the password reset script can for an administrator.
- Passkeys: sign in with a fingerprint, face or device PIN instead of a password, on servers opened over https.
- RetroArch cloud saves. RetroArch's own Cloud Sync can use Oneirodex as its server, with a password per device made under Account, Save sync. Battery saves are shared with browser play and handheld sync. When a device and the library both have a save, nothing is replaced until you pick one.
- Game pages have a save timeline: every kept save with its device, size and the playtime at that point, and a Restore button on the earlier ones.
- Playthroughs: start a second run from your current save, switch between runs, and pin the ones to keep.
- The saves inside synced PlayStation and PlayStation 2 memory cards are listed by game, and one save can be downloaded on its own.
- A live controller test under "Play setup and diagnostics".
- The release calendar can be followed from a phone or desktop calendar app.
- For other tools: `/api/metrics` in the Prometheus format, `/api/playtime/feed` for play trackers, and event hooks that call a web address with a signed message. See the dashboard widgets and settings guides.

### Changed

- Onei's night city, the screen that appears when a device sits idle, is now an animated show instead of one still picture. Onei walks the lantern route, lights the lamps and gets up to 22 routines on the way (fishing, juggling, hide and seek with Wick, tea with the Tram Keeper, a sneeze that blows the lights out), some of them rare or seasonal. The scene changes about every minute and the order is new each time; tonight's story scenes play in between, and the picture follows the theme, the weather and the time of night. Systems set to reduced motion get a calmer version.
- The default theme is set in IBM Plex Sans, with IBM Plex Mono for paths and codes. Both ship with the app. The other themes keep their own lettering, and the font picker still overrides it.
- Health: "Layout templates" and "Save layout" are now the Layouts button. A saved layout and the four templates are still there.
- Text, accent and status colours meet a 4.5:1 contrast ratio in every theme.
- Member pages: "nothing here yet" messages share one look with a soft backing, so they can be read over the theme's background scene. Plain text boxes and lists on Pair, Game servers, API tokens and Collections match the rest of the app.
- Admin tables: a column's filter is a small funnel button until it is used, and a filter with no match says so in plain words.
- Admin pages: section and connector names are written out (Game page, Downloads), file pickers match the other buttons, and tick boxes line up with their labels.
- The two RetroAchievements cards are named for what they do: the account, and matching games.
- Directions in messages name the menus as they are now, such as Connections › Metadata instead of Admin → Integrations.

### Fixed

- Backups could fail in containers where `/config` belongs to root, because the app runs as another user. The backup folder is now prepared at start. The Compose file also mounts it (`BACKUP_HOST_PATH`), so backups outlive the container.
- The standalone install makes backups with its own PostgreSQL programs, in its data folder.
- Backlog, Year in review and Tier list show a game's real cover instead of a placeholder.
- Onei's night city no longer stays on the first scene it picks.
- A mouse lying still no longer dismisses it when the page changes underneath.
- On a phone, the account menu opens below the top bar instead of pushing it apart.
- A finished, failed or cancelled scan no longer says "Processing" and the name of its last folder.
- A request holding a value the database cannot store (a NUL character, a number out of range) is answered as a bad request instead of a server error.
- Desktop companion: "Proton Hotfix" and "Proton Experimental" are no longer taken for the newest Proton when a numbered version is installed.
- Table names no longer appear as stray text beneath admin tables.
- Phones: Updates, Big Picture, Arr, Noctiflux and Images no longer scroll sideways, and News no longer leaves a large gap between its sections. Big Picture has one Friends button instead of two.
- The chat message box and its file picker have names for screen readers.

## [1.8.0] - 2026-12-24

**After updating:** a child account shows no games until an admin ticks its libraries under Admin, Users. Reference DAT files uploaded before this version need to be uploaded again to match on disc serials and on every regional dump.

### Added

- A guided tour of the app on first load, one for members and one for the admin side. It opens each page, highlights where it lives in the menu and says what it is for. Skip it from the first screen or at any point; the answer is kept with the account, so it is offered once and not again on another device. "Take the tour" in the account menu and on the Help pages replays it. Existing accounts are offered it once after the upgrade.
- Disc games are identified by their serial number. A PlayStation, PlayStation 2, PSP, GameCube or Wii disc image carries its product code (`SLUS-00594`, `GALE01`), and a compressed or converted image (RVZ, WBFS, a re-ripped ISO) keeps it even though its checksums no longer match the reference dump. A scan reads the code from the image, or from the file or folder name (`Game [SLUS-00594].chd`, also for PlayStation 3 and PS Vita), and looks it up in the uploaded reference DATs for that system, then on ScreenScraper when its app credentials are set. Reference DATs that list serials (the libretro Redump sets do) are read for them on upload; upload a set again to add its serials. A serial two titles share is not an answer.
- Console ROMs can be matched through Playmatch, a keyless community index from ROM checksums to IGDB ids. A ROM whose title search missed and that the reference DATs and the hash service don't know is asked of Playmatch by checksum, and takes the IGDB entry it names; games added earlier without IGDB move onto IGDB the same way. Only a checksum match counts, never a file-name match. The request carries the checksums, file name and size. Off by default; `ENABLE_PLAYMATCH=true` turns it on and `PLAYMATCH_API_URL` points at another instance.
- Members: the edit panel now also covers email, a new password, whether the account can sign in, whether its email is verified, and deleting the account. For a child account it lists the libraries the child may see; without one ticked, a child sees no games.
- Playtime is recorded for games played in the browser (EmulatorJS, WebRetro and Nostalgist).

### Changed

- About 160 API routes in 45 server modules no longer carry their own copy of the sign-in, CSRF, role and token-scope checks; one shared route class runs them, and each route states only what differs (who may call it and how it refuses). Every route answers every kind of caller as before: the same status, message, redirect and cookies, compared call by call against the previous build.
- Game servers: a server found on the network that is already on the list shows "Already added" in place of the Add button.
- Backups: deleting a backup asks first.
- Controller layouts: Clear asks before it removes the layout.
- Play calendar: editing a session note has a Cancel button, and Escape cancels too.
- The server stays responsive while it handles requests that send data. Sign-in checks and database work in those requests now run off the main loop, so one slow request no longer holds up chat, the library and everyone else.
- Delete from server and deleting an unmatched folder work the same way: files move to a hidden `.oneirodex-delete-*` folder, the library is updated, then the files are purged, and they are put back if the update fails. Delete from server now also works on mounts that force ownership or permissions (SMB/CIFS options, squashed NFS) instead of refusing.
- The companion command queue is kept in the database. Queue files from earlier versions are imported the first time each member's queue is used.
- Startup upgrades the database with migrations alone. Databases from before migrations existed are still adopted on first start.

### Removed

- The old `/download_game/<uuid>` and `/download_other/<kind>/<uuid>/<file id>` addresses. Downloads start from `/api/downloads/games/<uuid>`, with `kind` and `version_uuid` for an update or extra, as the `download_url` fields in the API now show; scripts that called the old addresses need the new one.

### Fixed

- Starting the standalone version twice no longer stops the database under the copy that is already running. The second start says Oneirodex is already running and exits. A move export holds the same lock.
- The Linux installer leaves your own `~/.pgpass` alone, and creates `.env` readable only by you from the start.
- The Windows companion finds Steam when it is installed outside Program Files.
- Health: the Refresh button no longer sticks when an automatic update starts at the same moment, and it now also reloads system details, recent events and the device list.
- Cover Art Studio: one action finishing no longer re-enables the buttons of another that is still running.
- PlayStation sync works in the Docker image: the `psnawp` client it needs is now installed, so setting `ENABLE_UNOFFICIAL_STORE_SYNC=psn` is the only server step.
- The PlayStation token field accepts the whole `{"npsso":"..."}` answer from Sony's cookie page as well as the bare value, and the form links to the sign-in and token pages. The Xbox form links to xbl.io. An expired PlayStation token now says how to get a new one.
- `--force-setup` works again on installs without the development packages. It empties the database, the next start rebuilds it and opens the setup wizard, and a failed reset exits with an error instead of reporting success.
- The Discover deals row no longer makes every visit wait while the deals service is down or has nothing to show.
- An Xbox account can be linked with only an OpenXBL key, or only a token file, instead of asking for both.
- Match review: suggestions that fail to load say so and load again on reopening, instead of claiming no game has that name.
- Game links to Twitch are no longer labelled itch.io, and other names that only contain a store's name keep their own label.
- Meta Quest store pages whose description contains quotation marks are read, and a page with a single genre no longer lists it letter by letter.
- Desktop app on macOS: a game that was running when the Mac restarted no longer blocks playtime reporting for later games, and old launch folders are removed. Playtime reporting for a game can start again right after the previous report ends.
- Moving a standalone install to a server: imported artwork and saves belong to the user the server runs as, a server in another time zone no longer fails verification, and an export that gives up on a slow database stops it.
- macOS installer: a games folder with a space in its name no longer aborts the install. Windows installer: the newest installed PostgreSQL is used, so 17 is preferred over 9.6. Docker: an external `DATABASE_URL` whose password contains encoded characters connects. Windows: stopping the server ends open connections after five seconds, as on Linux (`UVICORN_GRACEFUL_TIMEOUT`).
- Deleting a library works when a scan of it left unmatched folders behind. It used to fail with a database error.
- A full reset, or a reset of member accounts, keeps you signed in as it promises.
- Saving an API secret or mail password without the credential key ring says what is missing and where to mount it, in the setup wizard as well as the settings pages. The setup wizard refuses incomplete mail settings instead of saving them.
- Cover Art Studio: applying artwork to a game that already has some no longer fails.
- Unmatched folders: moving update folders and opening the row tools no longer fail with a security error, short system names (NES, SNES) are understood, and the search box starts from a cleaned-up name.
- Identifying a game by hand records its size on disk.
- A finished scan no longer shows the last folder as still processing, and the dashboard no longer counts a clean scan as failed.
- A connection that is down (qBittorrent, the hardlink pipeline) gives a readable error instead of a server error, and the message area no longer keeps saying "Importing…" after a failure.
- The folder browser shows the server's own error, and opens at the top folder when the typed path is outside the mounted folders.
- Trailers play and move on to the next one under the app's security policy.
- Chat rooms are listed once, with their unread and muted marks, and chat fits a phone screen. Friends who have the app open in a browser show as online.
- Support inbox tickets can be opened to read the full text.
- Newsletters are no longer addressed to accounts with a placeholder email.
- Admin pages show the result of an action that reloads the page, such as sending a newsletter.
- Your profile picture appears in the top bar and updates as soon as you change it.
- The downloads list and the custom emoji name field are fixed.
- Clicking the favorite heart twice in quick succession no longer fails.
- Members: if a child account's details do not load, its library boxes are locked. Before, ticking one and saving removed the rest of the child's libraries.
- Quick match searches for the whole name of a folder such as `F.E.A.R`; the last letter was taken for a file extension.
- Cover search, cover batches and Cover Art Studio release their database connection when a request fails partway.
- A negative `limit` on the library health API and a very large page number in the library no longer return a server error.

## [1.7.9] - 2026-12-22

### Changed

- Server settings are read one way everywhere. Settings that the running server used to ignore now apply as documented: `ENABLE_PCDOS_BROWSER` (on by default, so PC DOS browser play is offered wherever the dosbox core is installed), `IGDB_API_ENDPOINT`, `FONT_PATH`, `FONT_MAX_BYTES`, `TRUSTED_LINK_HOSTS`, the patch catalog settings, and the sign-in rate limit settings.
- Connectors on private LAN addresses (Prowlarr, qBittorrent, RomM, Noctiflux and the rest) are allowed by default on every install, as the setting always documented. Set `ALLOW_PRIVATE_LAN_URLS=false` to turn that off.
- Sign-in lockout now applies per address and account, so someone guessing a password elsewhere no longer locks the real owner out. A much higher account-wide ceiling still stops guessing from many addresses.
- An invited person can sign in straight away when no mail server is configured.
- Emulator save history keeps the newest 20 versions of each slot.
- The chat Voice, Screenshare and Party buttons are hidden until a voice client ships.

### Fixed

- Play sessions left open by a closed tab are ended on a quiet server too, not only when someone else plays.
- A damaged companion command queue is kept beside a fresh one and logged, instead of being replaced without a trace.
- Admin: removing an unmatched entry and moving or undoing update folders ask through the app's own confirm dialog.
- Digest emails link to your Site URL. The malware scan follows the admin toggle everywhere it runs. Folder size, NFO and sidecar metadata reads are held to the library folders. A scan queued by a finished Noctiflux download no longer blocks the scan queue. Room lighting is reset when a stale play session is closed.
- The server no longer stalls for everyone while it generates AI artwork, searches mod catalogs, probes a game server, retries a match, checks for updates, builds a folder ZIP, or sends account, mention and alert mail.
- Playing a disc game sends only the tracks its cue sheet names, not every disc file in the folder.
- A recurring scan goes back on its schedule after a failed or stopped run. A first scan of a large library no longer exhausts database connections, library watch no longer retriggers on Oneirodex's own files, and games copied in during a scan are picked up afterwards.
- Members who turn off "Let friends see what I am playing" are hidden from Activity, now playing and friend presence.
- Mention and message emails link to your Site URL. Mentions match names in any letter case, chat search finds results in rooms you can see, and reopening a conversation you left returns to the same one.
- Play sessions left open by a closed tab are ended and counted, and stopping twice no longer counts the time twice.
- Emulator saves no longer fill the quota with old history. A second disc or archive play no longer waits for someone else's download to finish. Resume downloads are not re-hashed on every request. Malformed xdelta patches and broken RAR archives are refused instead of served.
- Big Picture's Discover and Systems tabs reload after a failed or interrupted load, chat messages stay in their own room when you switch quickly, and Library favorites and statuses stay put while scrolling.
- A brief network or server hiccup shows "Try again" instead of "Sign in to continue".
- Admin: editing one user after another no longer carries the first user's role over, a role-only save keeps a child's age limit, and a failed library deletion says so.
- Desktop app: a dropped connection no longer ends playtime tracking, failed updates clean up after themselves and resume, and a game cannot be uninstalled or updated while it is running.
- Deleting a user no longer alters unrelated words in the audit log.
- Noctiflux bridge: the starter blueprints import again (current Noctiflux only takes the `noctiflux.blueprint` format and UUID step ids), and the element plugin works on the original file instead of Noctiflux' private copy, which has no extension or disc tracks. The plugin folder setting is `NOCTIFLUX_ELEMENT_PLUGINS`. Download the plugin again and add the starter blueprints again after updating.
- Noctiflux bridge: PS2 and PSP discs compress to DVD CHDs on the Noctiflux Docker image, whose packaged `chdman` was too old. A second Docker Mod installs `dolphin-tool` for RVZ.
- Noctiflux bridge: **Send again** works after a job was cancelled late or its swap failed, instead of skipping because the earlier result was still there.
- Noctiflux bridge: Wii U games are no longer offered CHD compression, and an HTTP 403 from Noctiflux now says why.

## [1.7.8] - 2026-12-17

### Added

- Noctiflux bridge: point Oneirodex at a Noctiflux file-processing server (Connections → Downloads → Noctiflux) and admins can send a game's disc images to be compressed to CHD (or RVZ for GameCube and Wii), 7z and rar games to be repacked as zip, and finished downloads to be unpacked into a library. The result is checked (name, place, file signature) before the library changes; playlists and the launch path follow the new file, the swap waits while someone is playing, and originals are moved to a folder you choose or deleted. Starter blueprints, an Oneirodex element plugin and a Docker Mod for chdman and 7z come with it. See docs/admin/noctiflux.md.

### Changed

- Discover's **Surprise me** is one press: it draws a game you haven't been shown this session and opens its page.
- The free games and deals rows show real tall covers instead of letterboxed wide banners, using Steam's own capsule art (cached for 30 days) and falling back to IGDB covers.
- Health widgets resize again from their edges and corners, cards in one row grow together, and the widget controls open from a small handle instead of covering the heading.

### Fixed

- Pages that failed to load after upgrading to 1.7.7 (Wishlist, Acquire, Calendar, Trailers, Ways to Play, Big Picture, Playtime, Servers, VR, Help, News, Welcome and Discover "See all") load again. Installed browsers no longer keep an old copy of the app, and a page that can't load its code reloads once. Page errors and the server's error pages now show an Onei slide that says what happened, inside the normal menus.
- Picking a folder in the Libraries scan drawer no longer closes the drawer.
- Manual identify works while a scan runs: listing games, saving a fix, and IGDB searches (scans now leave room in the IGDB rate limit for someone at the screen).
- The admin top bar shows one title when the rail is collapsed, using the rail's section names; Admin help uses the full window width; Favorites no longer shows a story scene above its empty message.

## [1.7.7] - 2026-12-16

### Added

- Big Picture is rebuilt as a ten-foot home: Home, Systems, Discover and Search tabs; the focused game large at the top over its blurred art; Continue playing from your own sessions; system-first browsing A to Z with letter jumps; a Guide menu (Play here, Surprise me, Downloads, Friends, Attract, Exit); search with an on-screen keyboard; a button legend that changes with focus; and a controller map on View or `?`. Pad buttons follow the standard layout, so Xbox and DualSense work the same, with key repeat on held directions.
- Steam playtime and last-played dates now come in with each Steam sync instead of being dropped. The game page shows hours and achievements from Steam, and each later sync adds the new playtime to the Playtime calendar on the day it was played (the first sync only records the total, so years of hours don't land on today).
- Steam achievements: played games get an unlocked / total count from each sync, shown on the game page.
- PlayStation sync (npsso) now also brings playtime and trophy counts, and Xbox can sync with an OpenXBL key from xbl.io instead of the python-xbox token file: titles, achievements and playtime. Both still need `ENABLE_UNOFFICIAL_STORE_SYNC`. Household fallback for Xbox: `OPENXBL_API_KEY`.
- Play status sets itself: a store saying you own a game you never played marks it Unplayed, the first play marks it Playing, and every achievement unlocked (Steam, or a mastered RetroAchievements set) marks it Completed. A status you pick by hand is never changed, and the game page marks an automatic one with "auto".
- Milestone notices: a set reaching 100 %, a wishlisted game you asked for arriving, and a scheduled store sync that worked last time and failed now each send one in-app notice (and reach Apprise / ntfy when `NOTIFY_SOCIAL_TO_BUS=true`). The first sync of a store never notifies.
- Admins see "Oneirodex X is out" on the dashboard when a newer release exists, with a link to the release notes and the update command. Oneirodex asks GitHub once a day for the latest release (nothing about your server is sent); `ONEIRODEX_UPDATE_CHECK=false` turns it off.
- Backlog page (More → Play → Backlog): every game you own and never started, shortest first by HowLongToBeat, with the hours it would take to clear them, length filters, a "Pick one for me" button, games left behind (under two hours and untouched for 90 days), and store titles you own outside the library and never played. Nothing to type: it fills in from play status and linked stores.
- Database backups from the admin app (System → Server → Backups): **Back up now**, download or delete a copy, and a nightly backup that keeps the newest 7 in `/config/backups`. Oneirodex keeps running while it backs up. `ONEIRODEX_BACKUP_DIR`, `ONEIRODEX_BACKUP_KEEP` and `ONEIRODEX_AUTO_BACKUP=false` change where, how many, and whether nightly. Restore stays a `pg_restore` command, shown on the card, since it replaces the whole database.
- Console ROMs can be identified by ScreenScraper: with ScreenScraper app credentials set (`SCREENSCRAPER_DEV_ID`, `SCREENSCRAPER_DEV_PASSWORD`, optional member account), a ROM that IGDB, reference DATs and the hash service don't know is looked up by checksum and comes in with box art, synopsis, developer, publisher and genres. Only a dump with that exact checksum counts.
- With the LaunchBox dump set up, scans also add a game from LaunchBox when its exact folder title names one game on the library's system (consoles, DOS, Windows and the other systems it maps).
- A folder name can name its IGDB game: `Hitman [igdb-1234]` imports that id directly and locks the match.
- Your own ratings and a tier list: rate any game in half stars on its page, and More → Play → Tier list sorts your rated games into S, A, B, C and D. Drag a game to another row (or pick a tier from its menu) to change the rating. Games you beat or completed and haven't rated wait at the bottom, one tap each. Ratings are private to you.

### Changed

- Scans no longer depend on IGDB alone. A library scanned before IGDB is set up (or while IGDB is down) is still matched from Steam, GOG and Epic titles and ROM hashes, with the same safeguards as after an IGDB miss; before, every folder was left as *IGDB unavailable*. Once IGDB is set up, later scans move those games onto IGDB's title, artwork and details in place (up to 100 per scan), keeping favourites, play state and downloads. The scan job says whether IGDB was not set up or unavailable.
- Same-title games released years apart ("Doom" 1993 and 2016) are told apart by the year in the folder name, and go to review when the folder gives none, instead of taking whichever IGDB listed first.
- ROMs identified by checksum move onto the IGDB game the hash service gives for that checksum, without a title search.
- Year in review (More → Play → Year in review): hours played, games, days with play and your longest streak, most-played games, a month-by-month chart, your first game of the year, longest sitting, biggest day, top rated, time per system and everything you finished, for any year you played. Download it as a share card image. Built from play sessions and synced store playtime, nothing to enter.
- Windows, macOS and Linux support from Steam: the game page shows which systems a Steam game has a build for, and the Library has a **Linux** filter chip (also in saved filters as `runs_on_linux`). New Steam matches get it right away; games matched earlier are filled in by an hourly background check that asks Steam for 40 games at a time (`ONEIRODEX_STEAM_OS_BACKFILL=false` turns it off).
- Friends see what you're playing on Steam: when you linked Steam and share your activity, the Friends list and your profile show your current Steam game ("In game · Portal 2 on Steam"), with Join when it's in the library. One Steam request covers the whole list and answers are kept for a minute. Needs the server Steam key and Steam game details set to public; turn off sharing in your settings, or server-wide with `ONEIRODEX_STEAM_PRESENCE=false`.
- Download my data: Account → Profile has **Download JSON** (every record: play status, ratings, favorites, playtime and session notes, collections, store titles with playtime and achievements, requests, shelf copies) and **Download CSV** (one row per game for a spreadsheet). Sign-ins, tokens and passwords are never included.
- Setup's API step says what each service adds and links to where its key comes from (Steam, SteamGridDB, Giant Bomb, MobyGames, TheGamesDB). Typing or pasting a key ticks that service's box for you; a password manager filling the field still doesn't.
- Dashboard widget endpoint: `GET /api/widget` with a read-only API token (new **Dashboard widget** token preset) returns games, libraries, systems, who's playing, hours this week, open requests and scan state for Homepage, Dashy, Glance or Home Assistant. Setup and a Homepage example are in docs/admin/dashboard-widgets.md.
- The member app now also speaks French, German, Italian and Portuguese (Library and its filters, as Spanish already did). Account → Profile has a Language picker, and a member who never picked one gets their browser's language.
- Import from RomM (Libraries → Import from RomM): give the RomM address and an API token or username and password, and Oneirodex lists each RomM platform with the folder it found on this server. Import makes one library per platform and scans it, then **Apply matches** uses RomM's IGDB IDs for any folder the scan left unmatched. ROMs must sit on a path Oneirodex can read; a RomM server on your LAN needs `ALLOW_PRIVATE_LAN_URLS=true`.

### Security

- The public demo (`ONEIRODEX_PUBLIC_DEMO=true`) is now read-only: visitors share one account, so changing its password, posting in chat, making tokens or saving anything is refused with a clear message. Signing in and out and browser play still work. `ONEIRODEX_DEMO_READ_ONLY=false` allows changes.
- A fresh install asks for a one-time setup code before it creates the first admin, so whoever finds the open port first can no longer claim the server. The code is printed in the container log (`docker logs oneirodex | grep -i "setup code"`) and forgotten once the admin exists. `ONEIRODEX_SETUP_CODE` sets your own; `ONEIRODEX_SETUP_CODE_REQUIRED=false` turns the check off.

## [1.7.6] - 2026-12-16

### Added

- Built-in HTTPS for the container: set `ONEIRODEX_HTTPS=true` and Oneirodex serves HTTPS on its usual port, no reverse proxy needed. Mount your own certificate (`ONEIRODEX_TLS_CERT_FILE`, `ONEIRODEX_TLS_KEY_FILE`), or list the LAN IPs and names members use in `ONEIRODEX_TLS_HOSTNAMES` and a self-signed certificate is created in appdata `tls/` and renewed before it expires. Secure cookies turn on with it. The Unraid template has the new fields.

### Changed

- Failed sign-ins now say what is happening: the last three tries before a pause warn how many are left, and a paused sign-in says how long until it can try again (for example "try again in 4 minutes") instead of "wait a few minutes".
- Sign-in pauses are per account: one member's failed tries no longer lock out everyone else from the same address (a household behind one proxy). An address is only paused as a whole after five times the per-account limit.

## [1.7.5] - 2026-12-15

### Added

- muOS and KNULLI handhelds can sync with Oneirodex: a small shell script pairs with a code, copies the games in your favorites (or one collection) into the firmware's ROM folders, and keeps battery saves in step with browser play, keeping both copies when they disagree. See docs/user/handheld-sync.md.
- Event hooks: with `ENABLE_PLUGIN_HOOKS=true`, scripts in `config/hooks/<name>/plugin.json` run when a scan, download, play session or notification happens, with the event as JSON on stdin and no server secrets in their environment. Plugins lists them with a Test button and recent output.
- The desktop companion can publish its installed games to Apollo or Sunshine as Moonlight apps, so Moonlight lists the library and starts games through the companion. Remote play settings now offer Apollo, which gives each client its own virtual display.
- PC saves sync between computers. The desktop companion's new Sync saves button uploads a game's save folders (from the community save manifest) to your server, or restores newer saves another device uploaded after backing up the local ones. When both computers changed the saves, it asks which to keep instead of merging. The server keeps the last 20 revisions per game (`PC_SAVES_DIR`, `PC_SAVE_MAX_MB`).
- Game servers can be found on the household network: admins press Find servers on the network on the Game servers page, and every server answering a Steam server query (Source games, Valheim, Rust, 7 Days to Die and others) is listed with an Add button. Servers added with a `udp://` address show their map and player count live.
- Linux seats can play Windows builds of PC games: the desktop companion runs the game's .exe through umu-launcher, the newest Proton Steam installed (GE-Proton first), or Wine, with a separate prefix per game. Set `ONEIRODEX_WINDOWS_RUNNER` to pick a specific one.
- The desktop companion can keep several Oneirodex servers. Save this server stores the server's address, with its token in the computer's credential store, and Switch connects to another saved server. Installed games stay on disk when you switch.
- PC games get a Controller tab for a gamepad-to-keyboard layout (two presets, then any button, d-pad, trigger or stick direction to a key). The desktop companion loads it in AntiMicroX when you press Play, on every computer you use, and unloads it for the next game without one.
- On Windows the desktop companion finds the runtime installers a PC game ships (Visual C++, DirectX, .NET, XNA, OpenAL, PhysX) after it installs the game, and offers Install runtimes. Each runs unattended with its own Windows permission prompt, and the button disappears once they have all installed.
- Browser play has an Achievements panel: the game's RetroAchievements set with your progress, refreshed every few minutes while you play, with a note when a new unlock appears. Unlocking itself still needs RetroArch or another RetroAchievements emulator, because the browser cores are built without the achievements runtime.
- Translation patches can be played in the browser: each patch on a game's Translations tab has Play patched, and the server applies it to a copy of the ROM for that session. xdelta and PPF patches join IPS, BPS and UPS, and a patch made for another dump of the game is refused with a clear message. The desktop companion falls back to the server when Flips is not set up or cannot read the format.
- Ambient lighting can drive a WLED strip (accent color or presets) or OpenRGB (load a saved profile) while a game is playing, beside Hyperion.ng and Home Assistant.
- The browser-play core picker on game details is now remembered per device for the whole system, so a phone and a PC can use different cores. Picking the household default clears it.
- Pair the desktop companion with a code instead of pasting a token: choose Pair with a code, then scan its QR code with your phone or type the code on the new Pair a device page. The device gets its own token, which you can revoke on API tokens.
- A Game servers page (More › Play) shows each household server, whether it is up, its address and how to join. Admins add and edit servers there, and with `GAME_SERVER_DOCKER_HOST` set they can start, stop and restart a server's container.
- Two more metadata sources: an offline LaunchBox Games DB dump (exact title and platform, with box art) and VNDB for visual novels. Each has a switch under Metadata providers.
- Discover's deep-discount row can also draw on IsThereAnyDeal when `ITAD_API_KEY` is set, and marks deals at their lowest price yet.
- Game details offer Open in GOG Galaxy, Amazon Games, Heroic or the Epic library when you own the game there, beside Launch in Steam.
- Libraries › Library tools › Disk health lists games stored twice, files at a library root that no game uses, and games whose files have gone. It only reports.
- Game details have a My copies tab for your own copies of a game: edition, region, condition, what came in the box, price paid, where it lives and who borrowed it. Only you can see them.
- Playtime shows a year-long play calendar with your current and longest streak, and lets you add a note to each recent session.
- Collections can hand out private RSS and JSON feed links for a shelf, your favorites or your wishlist. Each link shows game names only, follows what you can see, and can be revoked.
- Metadata enrichment can fall back to Wikidata, with no key, for a description, release date, developer, publisher and genres when every other source misses. It matches exact titles only and can be switched off under Metadata providers.
- Game details show a Linux / Deck fact for Steam games: the ProtonDB community tier with its report count, and Valve's Steam Deck rating, each linking to its source. Answers are cached for three days; set ENABLE_LINUX_COMPAT=false to turn the lookups off.
- The desktop companion can add the games installed on a PC to Steam as non-Steam shortcuts, with cover and backdrop art, for Steam, Big Picture and Steam Deck Game Mode. Each shortcut opens the game through the companion. Other launchers' shortcuts are left alone, and the original shortcuts file is backed up the first time.
- Games now keep their age ratings (PEGI, ESRB, USK, CERO and others from IGDB, plus Steam's age gate), shown on game details. A child account can have an age limit under Users, with an option to also hide unrated games. Libraries › Library tools › Age ratings fetches ratings for games matched before this release.
- Game details have a History tab: a timeline of when the game came out and arrived, its update and extra files, and your own downloads, play sessions with notes, saves and copies. Other members' activity is never shown.
- Store ownership imports can be previewed first: Preview shows, row by row, which titles will link to a library game, which go to review, which stay unchanged and which are skipped, with the reason. Nothing is saved until you import.
- Scan & match settings can require several sources to agree before a scan imports a folder or adds it to a game you already have. With 2 or more, a folder only IGDB recognised waits in Review. IDENTIFY_AGREEMENT_MIN still overrides it when set.
- Play setup and diagnostics on game details now also say whether the game can be downloaded to this device, started on your desktop companion (and which ones are online) or streamed through remote play, and what to do when it can't.
- Games without cover art now show Onei's night city along the foot of their placeholder cover, lit in the theme's colors.
- Onei's story goes on: chapter two, "Colors on Arcade Row", follows chapter one and opens a new neighborhood. A household that finished chapter one starts it at its first night.
- Onei's chapter three, "The Last Tram": a fallen wire in the new Tram Yard keeps the last tram asleep until Onei holds it together.
- Onei's chapter four, "Lamps That Grow": in the new Moss Market lamps grow from seed, and Onei plants one by the harbor stone that stays lit.
- Onei's chapter five, "The View from the Hill": the great lamp on Observatory Hill is relit and shines over every place of the city from then on.
- Onei's chapter six, "High Tide": the new Tidal Library floods, two shelf lamps drift away, and Onei builds a higher causeway that stays.
- Onei's chapter seven, "Paper Boats": paper boats bring notes to the new Paper Docks, including some from far out at sea, and a garland of lanterns stays across the docks.
- Onei's chapter eight, "The Humming Wood": a silent mast in the new Signal Grove is tuned with the tram bell, and a mast in the Tram Yard sends the song out to sea.
- Onei's chapter nine, "Fruit of Light": lamps ripen like fruit on the new Orchard Roofs, and Moss Market keeps a stall of light-fruit for the long walk ahead.
- Onei's chapter ten, "The Quiet Lighthouse": Onei carries light-fruit out along the causeway and relights the lighthouse. Its beam then crosses every place, and the story ends with every lamp lit.

### Fixed

- xdelta patches larger than one window no longer fail as damaged; BPS patches are read within bounds and UPS patches apply in linear time.
- Patched ROM downloads share the extraction slot and size budget with other downloads.
- Two PC save uploads at the same moment no longer overwrite each other.
- JSON API routes stop reading a request body once it passes the route's limit, and an approved device pairing can only be claimed once. Pairing starts are rate limited per address.
- ClassInd 10 and 14 and other ratings IGDB spells out as words now carry an age and count toward a child's age limit. Changing only one of a child's age limit settings keeps the other.
- The desktop companion picks the newest Proton by version, so Proton 10 wins over Proton 9.
- The downloaded LaunchBox dump is now refreshed instead of kept forever, and a dump that fails to index is tried once instead of for every scanned game.
- Event hooks prefer a script in the hook's own folder over one on PATH, and a running hook is stopped on shutdown.
- Feed links use the Site URL from Settings, LAN server discovery no longer drops servers, and the play streak holds until a full day passes without play.
- Removing a copy, revoking a feed link and stopping or restarting a game server now ask first. Feed links get copy buttons, Age ratings can fetch all remaining games in one go, and an event hook test shows its result in place.

## [1.7.4] - 2026-12-15

### Added

- The desktop companion can install and launch a native port (such as Zelda 64: Recompiled) that your server keeps in a `Ports/<port id>/` folder beside the ROMs, and shows where the game's ROM is when the port asks for it.
- Admins can add their own native ports, or attach a port to specific games, under Admin → Play → Native ports.
- Members can see each save's history in the game's Saved states panel, preview an older version and restore it. Battery saves are listed too.
- Onei's night city now follows the household: every member sees the same night, and library milestones move the story on. It appears after five idle minutes (off per device in Preferences) and on empty favorites, wishlist and filtered library pages.
- Onei's night city now has weather: rain, fog and, in winter, snow, the same for everyone in the household each night, plus a horizon glow at dusk and before dawn.

### Changed

- Fold more admin cards: AI assist, Arr, the artwork editor, quality profile scoring, emulator firmware and release watch, browser player, RetroAchievements and ambient lighting.

### Fixed

- Redraw the Filled, Duotone and Mono icon packs' key and refresh glyphs, which showed detached pieces, and give Mono a compass for Discover instead of a second star.

## [1.7.3] - 2026-12-14

### Added

- Open the server folder browser by clicking any folder path field in admin.
- Rebuilt admin Help with topics, and game trivia while pages load.

### Fixed

- Explain why an IGDB secret can't be saved when the store credential key ring is missing, warn on the page, and trim pasted credentials.
- Reset the cached IGDB token after new credentials are saved and show Twitch's reason when sign-in fails.
- Show page titles in the admin rail and tidy the Find tools.

### Changed

- Update FastAPI, SQLAlchemy, uvicorn, httpx2, cryptography, a2wsgi, TanStack Query and Virtual, Prettier, typescript-eslint and serde.

## [1.7.2] - 2026-12-13

### Added

- Read-only stable and prerelease tracking for RetroArch and EmulatorJS.
- Health layout templates and a personal saved arrangement in the browser.
- Server folder browsing when adding multiple libraries from a folder.

### Fixed

- Let Health widgets expand to fit their tables and other data.
- Make setup steps uniform and remove the add-library reminder bar after setup.
- Use frontend-relative game paths in ES-DE and Pegasus exports.
- Give the lantern-route Onei a broad shell and distinct pincers.

## [1.7.1] — 2026-12-11

### Added

- Preview update organization, apply selected moves with undo, or opt in to organization after a scan.
- Review suspected mismatches across PC and console libraries, and look up games by IGDB, Steam, or GOG ID.
- Download full or thin companions from Account. The desktop companion supports per-device install status, failed-command recovery, package SHA-256 checks, launch links, and registration of existing installs.
- See known native ports on ROM games and the first Onei lantern-route scene on empty library pages.

### Fixed

- Align release metadata with the version used for the Docker image and desktop installers.
- Preserve detected saves by default when uninstalling from the desktop companion.

### Fixed

- **Rebrand generated artwork keeps the art you chose.** It now replaces only covers Oneirodex generated with default settings. AI artwork and covers customized in Art Studio (headline, subtitle, title size or provider background) stay as they are, the replaced files are removed, and the confirmation uses the themed dialog.
- **Only librarians and admins can browse a game's files**, matching who can see its disk path. Folders with a colon in their name, such as "Zelda: Extras", now open.
- **Queue rematch respects reviewed duplicates** and no longer turns a reviewed or flagged duplicate back into Unmatched.
- **Queue rematch works after a subfolder scan.** Entries outside the last scanned folder run under their configured scan location instead of being skipped, and skipped entries say why.
- **Queued rematches no longer show as a library's last scan** in the Libraries table.

## [1.6.9] — 2026-12-07

### Fixed

- Improve keyboard focus in dialogs and preserve drafts when folding admin cards.
- Update Python, Rust, npm, and GitHub Actions dependencies.

## [1.6.8] — 2026-12-07

### Fixed

- Keep artwork and update-placement loading inside their panels.
- Use themed dialogs for quality profiles and in-app collection error feedback.
- Keep the game folder browser within the viewport, show accurate clipboard feedback, and distinguish the library folder from save paths.
- Fit collapse controls inside stacked Health and Ops cards.

## [1.6.7] — 2026-12-06

### Changed

- Edit an unmatched search, review match evidence, and search catalog candidates without leaving the Unmatched page.
- Place standalone updates using a same-library title match or a confirmed destination folder.
- Browse game folders in Oneirodex and find native VR utilities under VR Apps.
- Collapse artwork, dashboard, and Attract cards. Dashboard widgets also support reordering in the stacked layout.
- Add an optional Ko-fi link to Admin Help and the distribution listings.

### Fixed

- Make the catalog hover caption span the full tile and align corner radii across built-in themes.

## [1.6.6] — 2026-12-05

### Changed

- Admin Help restores the administrator guide, with expandable topics covering setup, scans, access, email, and maintenance.
- Health and Ops use a denser layout, with drag grips, larger resize handles, and a preview snapped to the grid.
- The rail mascot opens Discover by default. Admins can change or reset its destination in Look → Interface.
- Attract Mode groups playback and trailer filters in a compact form.

### Fixed

- The browser tab icon follows the active theme’s accent. Preferences gives only the selected theme card an accent border and checkmark.

## [1.6.5] — 2026-12-05

### Added

- Admin Help now opens an operator guide directly from the admin shell.
- Queue one or several catalog or Unmatched entries for a rematch. Unmatched shows the matching reason and lets you edit the search name in the table.
- Cover Art Studio adds larger titles, provider backgrounds and a bulk rebrand action for generated game artwork.

### Fixed

- Game Catalog opens each new page at the top and restores the previous page and scroll position when returning from a game.
- Systems are grouped by manufacturer and sorted by name. Look uses compact theme cards.
- Browser sessions recover from expired CSRF signatures without reloading the page. Admin startup omits the loading bars.
- Jaguar cartridge formats and multi-file Saturn and Dreamcast discs are recognized during ROM preparation. Yabause can use its emulated BIOS for compatible single-disc games.

## [1.6.4] — 2026-12-04

### Fixed

- **Deleting a duplicate can no longer remove the copy you keep.** The check that the duplicate folder and the library copy are separate now looks at where they really are on disk, so a symlink or a second mount of the same share is caught. Deleting a folder from Unmatched also refuses when other library games live inside it, and a duplicate delete only goes ahead when the folder is still listed as a duplicate of the game being kept.
- **Refresh artwork in the admin image editor reports success.** It used to show an error even though the refresh had started.
- **Members no longer see scan status or server folder paths** in the libraries list. Admins and librarians still do.

## [1.6.3] — 2026-12-03

### Changed

- **One context menu style everywhere.** Every context, row and overflow menu (game tiles, game details, library selection bar, Trailers, admin Libraries, Unmatched folders, dashboard Add widget, account menus) now shares one compact command-list look: icon column, section dividers, destructive actions in red at the end, side submenus, and full keyboard support. Menus no longer get clipped by tiles or scrolling tables.
- **New logo: Onei.** The app showed three different logos (a moon over a controller in browser tabs and the README, a gamepad on the desktop and mobile apps, and a shelf of cases inside the app). They are all now Onei, the sleeping dream-kaiju: favicons, home-screen and PWA icons (with a proper maskable icon), desktop, Android and iOS icons, the sidebar mark, sign-in and setup, and the "no cover" placeholder art in every theme, which paints Onei in that theme's colours.
- **Long admin pages fold.** Pages that combine several former pages (Rules, Access, Community, Messages, Metadata, Downloads, Mail & SSO, Plugins & AI) now show each part as a one-line header with its current state, such as "3 filters" or "Mail off". One part is open at a time, the page remembers which one, and old links open their own part. Rules goes from about seven screens of scrolling to one.

### Fixed

- **Every theme now colours the leftovers that stayed default.** NEW, update, missing, owned and other tile badges take the theme's accent and surfaces instead of one fixed blue. Plain links, inline code (folder paths, file names), checkboxes, table rows and pagination follow the theme instead of Bootstrap's blue and pink. The Preferences dialog no longer has a green tint in non-green themes, and its Save button text uses the theme's contrast colour.
- **Systems shows console art in every theme.** Graphite Studio, Signal Room, Deep Space Media and Tideglass Observatory have no console art set of their own yet, so their tiles fell back to small outline drawings. They now use the default art until Art studio makes a themed set. Tile names are no longer underlined like links.
- **Admin Help opens the Help page.** The Help row under Dashboard (and the top bar's Help link) went to a list of quick links to admin sections instead of the guide. It now opens the full Help page, and old `/admin/help` links forward there.
- **Every admin setting is findable again after the regroup.** Find tools now lists each server switch and household preference by its own label (for example "Show version" or "Enable play status tracking") and opens the page that owns it, and it still finds pages by their pre-regroup names, such as LiveKit voice, Ops glance, Indexers or Server settings.
- **The challenge solver sits with the indexers.** Its settings moved from System › Modules to Connections › Downloads, under the Arr module and indexers it serves.
- **Old Meta / Quest links open the Meta Quest store switch** under Connections › Metadata, instead of the Store connections page, which has no Meta settings.

Admins: run **Reset Default Themes** after updating so the badge colours reach the library volume.

## [1.6.2] — 2026-12-03

1.6.1 was not published as an image, so this is the first release image with the 1.6.1 changes listed below.

### Changed

- **Admin regrouped into seven sections.** The rail now lists Dashboard, Libraries, Members, Experience, Play, Connections and System. Each folds out its pages like Users always did, and the whole rail still collapses to icons. The top bar shows only the page title and its actions, and no page has tabs inside it any more.
- **Related pages are combined.** Pages that belonged together now stack as titled panels on one page: Rules (scan filters, file extensions, scan/match policy, ROM reference sets), Access (invites, quotas, whitelist), Community, Look (themes and Art studio), Messages (announcements and newsletter), Metadata, Downloads (Arr, quality profiles, storage), Mail & SSO, and Plugins & AI. Every old URL still works and scrolls to its panel.
- **RetroAchievements has its own page** under Play › Achievements, joining the credentials and ROM matching that used to be split across Emulators and Integrations. The Integrations hub is retired; its links open the page that now owns each provider.
- **Dashboard is one Health page.** The Dashboard and Ops boards showed the same server summary twice; Ops' fuller board (services, logs, devices) is now Dashboard › Health, and `/admin/ops` links land there. The in-page tool directory is gone; Find tools in the top bar covers it.
- **Server settings moved to the pages they affect.** Scan, local metadata, image download, HLTB, interface, home, game page, invite and newsletter switches now sit on Libraries › Rules, Connections › Metadata, Experience › Look/Home/Game page/Messages and Members › Access. System › Server keeps the site URL, server info and disk deletion.
- **Duplicate switches removed.** Modules no longer repeats switches that another page already owns (updates/extras folders, Attract mode, Arr module, AI assist, child voice lobby), Scan / match policy is the one place for propose-only scanning, and the completed-downloads hardlink tool moved from the Arr panel to Storage / hardlinks beside the single-file tool.

## [1.6.1] — 2026-12-03

### Changed

- **Libraries and scans are one admin page.** The rail has a single Libraries row; its Libraries, Activity, Review and Rules views are tabs in the top bar, with Review and Rules sub-views beside them. Review shows how many folders are waiting and Activity how many scans are running.
- The Libraries table shows each library's review count, last scan and one status (scanning, failed, to review, up to date), with a banner while a scan runs. Scan opens a side drawer with that library's scan options and schedule; Edit, Group, Delete and Rescan with last settings moved into a ⋯ menu. Adding libraries (one, from a folder, or by CSV/JSON) is an **+ Add library** menu, and tidy folder names, rename and update checks are under **Library tools**.
- Manual identify, Unmatched, Suggested fixes and the artwork queue live under Review. Art studio is listed only under Settings → Presentation. Old Scanning, Library tools and scan-controls links redirect to the new page.
- Dependency updates: FastAPI 0.165, SQLAlchemy 2.1.9, Pydantic 2.14.4 (pydantic-core 2.50.5), Authlib 1.9.10, email-validator 2.4, python-multipart 0.0.34 and a newer psnawp; TanStack Query 5.108, React Router 7.18.7 and Tauri API 2.13 in the web apps and desktop client, plus patch updates to the desktop client's Rust crates and front-end dev tooling.

## [1.6.0] — 2026-12-01

### Changed

- **Delete from server is crash-safe.** Files move into a hidden `.oneirodex-delete-*` folder next to the game, the library entry is removed, then the files are purged. If anything fails in between, the files are put back; interrupted deletions are finished or recovered by the background worker. A deletion that still can't finish after a day stops blocking the game and leaves its files in place, with both paths in the log. Works on NFS, SMB and Unraid user shares; symlinked games and mounts that force ownership or permissions get a plain refusal instead.
- **Queue companion commands for offline devices.** Install, update and uninstall can be queued for a companion that is offline and run when it reconnects. The Downloads page has a Companion queue that lists every pending command with the device name and lets you cancel one before the companion picks it up.
- Xbox ownership sync now uses the maintained `python-xbox` package instead of `xbox-webapi` (same token JSON and `xbox-authenticate` command).

### Fixed

- The open Companion queue refreshes after a download, install, update, or uninstall command is queued.
- Delete from server explains when the games mount is read-only or the service account lacks write permission.
- Match re-checks treat a Meta store or Brave Search outage as unchecked instead of "no match", and a paused source lets one probe through after its cooldown.
- Meta store searches keep a normal browser User-Agent (with Oneirodex and its version at the end) so Meta does not turn them away.
- Companions that were already paired can receive queued commands without re-pairing.

## [1.5.1] — 2026-11-28

### Changed

- **The game details ☰ menu has everything the library tile's menu has.** Admins can now Refresh Images, Move Library, Remove from library and **Delete from server** (when deleting on disk is enabled) right from the details page, each behind a confirm, and the page goes back to the catalog once the title is gone. Members get the menu too, with Report an issue. The longer menu opens over the hero instead of running off the left edge or under the Summary.
- **Companion queue** on the details page is now a button like Download, Install, Update and Uninstall instead of a stray disclosure triangle; the queue opens as its own row under the buttons.

### Fixed

- **Wrong matches are no longer hidden for a month after an IGDB outage.** The post-scan check that fixes wrong matches marked a game as checked even when IGDB or a store lookup could not be reached, so it skipped that game for 30 days. It now tries again on the next scan.
- **Turning off Free games now hides the Discover Free games row** in the Docker image. The row read its switch through a library only present in development installs, so it always showed, including stale giveaways with no end date.
- **Scans no longer slow to a crawl if Meta changes its store search.** After three failed searches in a row, Meta store search (and the Brave fallback) pauses for an hour instead of being retried for every unmatched PC folder, and answers are reused for 15 minutes so one scan asks Meta about a title once.
- **Parallel scans no longer wait on each other's rate limits.** A pause between requests to one site (for example the Meta store's 1.5 s) used to hold up IGDB, Steam and every other lookup in other scans at the same time.
- A title applied from AI triage is now kept by later scans, like one chosen in manual identify.

## [1.5.0] — 2026-11-28

### Changed

- Scan page: **Browse folders** opens the same folder picker popup as Libraries (it used to spill an unstyled folder list across the page). The picker starts in the folder already typed, lets you switch scan location, and both pages now share one component. The location dialog no longer leaves a large gap under the location switcher when there is more than one location.
- Scan page layout: Library and Game layout share a row, the folder field and Browse folders sit on one line at the same height, each option checkbox sits beside its text instead of above it, and Start scan has its own action row.
- New scan options, grouped under **Matching**: *Retry folders left unmatched* (turn off to scan only folders the library has not seen before), *Re-check existing matches* (turn off to skip the post-scan check that fixes wrong matches), and *Review before adding* (this scan sends matches to Unmatched for review instead of importing them, without changing the global propose-only setting). They are saved on the scan job, so queued, scheduled and "Scan again" runs keep them, and the batch scan API accepts them too.
- The 3D library rooms look much more realistic. The themed rooms now use real scanned wood for floors and cabinets, velvet-weave upholstery with a fabric sheen, and textured plaster, carpet or deck-plate walls and floors in place of flat colours. Lighting comes mostly from an image-based environment instead of flat ambient light, lamps and glowing trim softly bloom, and colours go through a neutral, photographic tone curve.
- A new **Graphics** setting in the room controls (Low, Standard, High). Standard adds antialiasing and bloom; High adds ambient occlusion (soft contact shading in corners and under furniture), sharper key shadows and soft lamp shadows. Low renders like before for older hardware. The choice is remembered per member and stays in step with the Moonfall quality setting. Headsets always skip the post-processing for frame rate.
- three.js updated to 0.187 (folds in the three.js part of Dependabot #298).
- Generated "No cover art" tiles are readable again. The game's title is set much larger, wraps over up to five lines to fill the tile, sits on a darkened band with an outline so it reads over any theme art, and stays legible down to the smallest tile size. A wide theme face (Afterglow's pixel font) gives way to a plain bold face for long titles instead of shrinking to a few pixels, and a bundled Inter Bold replaces Pillow's thin default face in the Docker image (which also fixes accented titles such as "Pokémon"). Existing placeholders are redrawn automatically.
- Unmatched folders: the filter panel and results table now fill the whole page width instead of stopping at about 1,100px in the middle of a wide window. Long folder names and match reasons use the extra room.
- Admin pages look the same from page to page: every panel heading uses one size (they ranged from 16 to 32px), SMTP and IGDB Save / Test are ordinary buttons instead of oversized or full-width ones, primary buttons on AI assist, Arr and other forms no longer stretch across the panel, Start scan sits at the left like every other form's submit button, and Users & access is laid out like every other page.
- Admin pages name themselves once, in the top bar: the highlighted section tab when the bar has one, otherwise the page name beside the menu button. The large title and divider at the top of every page are gone.
- Top bar buttons always fit: they no longer run under Find tools on a laptop-width window (section icons drop first, then buttons wrap). Unmatched folders' maintenance actions (Clear Unmatched, Clear All, Fix false duplicates, Backfill kind hints) moved into one Tools menu beside Export. Links that repeated sidebar entries (Users, Invites, Scan / match policy, Art & images, Danger zone) are gone, and Library tools no longer lights up Scanning.
- Discover rows' end caps (the ‹ › scroll controls) are small round buttons in the row's side gutter, styled like the rest of the chrome. They used to be full-height dark slabs that covered the edge of the first and last tile, the row's See all link and part of the scroll bar; tiles scrolled past either end now fade out before they reach the caps.
- Game details page: screenshots sit in one horizontal strip, the admin ☰ menu on the page opens reliably, and library tools for the game moved into the details tabs.

### Fixed

- **Free games is its own Discover row again.** Store giveaways were folded into the News row, where the server's announcements and the "News" title buried them. The new **Free games** row (Elsewhere zone, right after News) lists live offers, soonest-ending first, and each tile says when the offer ends; See all opens News → Free now. Existing installs get the row on their next start. News now carries only the server's announcements.

## [1.4.1] — 2026-11-26

### Added

- Scans find Quest-only games on the Meta Quest store by themselves. When IGDB, Steam, GOG and Epic have nothing, a PC or VR folder is searched on the Meta store and imported under the store's title, with its art, developer and genres ("Golden Gloves Boxing VR" becomes "Golden Gloves"). Meta's own store search is used first; set `BRAVE_SEARCH_API_KEY` to fall back to Brave Search when Meta's search is unavailable. A store link in the folder name or in a `.url` file still works, and Manual Identify has a Meta Quest button that takes a pasted store link.
- Scans fix their own wrong matches. After each scan of a PC library, games whose folder name disagrees with their title are looked up again, and re-matched in place when another title clearly fits the folder better (up to 25 per scan). Favourites, play state and downloads stay with the game, and folders that were marked as duplicates of the wrong title are identified again. Titles chosen in Manual Identify are never changed.

### Fixed

- VR editions are no longer matched to, or filed as duplicates of, their flat game (Green Hell VR is not Green Hell). Scans search the VR title first and accept the flat title only for VR products.
- VR games no longer go to review because a store lists the flat game under the same name.
- Folders with a series number the catalogue leaves out now match (Leisure Suit Larry 9 Box Office Bust is Leisure Suit Larry: Box Office Bust).
- A folder is no longer called a duplicate because an existing game was matched to the wrong title, or because a name filter cut "Remastered" from its name.
- Accented and dotted titles (Brütal Legend, D.E.C.A.Y) no longer read as a store disagreement.
- A store title with a sequel number the folder lacks, or the other way round, is no longer accepted as a spelling variant ("Golden Gloves 2" is not "Golden Gloves").

## [1.4.0] — 2026-11-23

### Added

- Explore eight themed 3D library rooms with physical catalog cases, mounted displays and distinct furniture. Visit any room without changing your account theme.
- Play Moonfall Pinball in Aurora Observatory with three mission routes, guided practice, pause and resume, and graphics and comfort controls.
- Save Moonfall progress and personal bests to your account. Conflicting revisions prompt you to choose which run to keep.

The seven other rooms open for browsing. Moonfall is the playable room game in this release.

## [1.3.3] — 2026-11-21

### Added

- Each theme has its own icon pack, drawn in a different hand: outline (Oneirodex), sprout (Mosslight), pixel (Afterglow Arcade), hairline (Graphite Studio), dial (Signal Room), bubble (Tape Deck), orbit (Deep Space Media) and engraved (Tideglass).
- Eight new stock avatars (fox, robot, owl, cat, astronaut, ghost, frog, knight), drawn in each theme's own style; your avatar follows your theme.
- Each theme has its own "no cover" art and library hero, and games without cover art show their title on the theme's art in the theme's lettering.
- The default theme has its own room: a dream room at night with an aurora sky and the crescent moon from the new mark.
- The theme picker shows a miniature of each theme — its room, avatar, icons, cover frames and lettering — instead of a colour chip.

### Changed

- The theme's room stays visible once a page has loaded, gently blurred and darkened per theme (vignette, spotlight or cinematic) so covers and text stand in front of it; the rail and top bar are lighter glass.
- Cover tiles have a per-theme frame and headings use the theme's display face (bundled pixel, mono and display fonts for Afterglow Arcade, Signal Room, Tape Deck and Deep Space Media).
- New Oneirodex mark (a crescent dream-moon over a controller) for the app icons and favicons, replacing the former default cover, library hero and app icons.

### Fixed

- Stock avatars and per-game placeholder covers followed the default theme for everyone, because the theme lookup depended on a sign-in helper the served app no longer has. They now follow each member's theme.

## [1.3.2] — 2026-11-20

### Fixed

- An exact IGDB title now wins over its own subtitled variants. "Jagged Alliance 2" next to "Jagged Alliance 2: Wildfire" (or "Heads Will Roll: Reforged" next to "… - Not a Hero") scored as a tie and was left unmatched; a lone remastered entry still matches its base folder name, and several variants without an exact title still go to review.
- IGDB requests retry a read timeout, connection error or rate limit twice (after 2 s and 5 s) before a folder is recorded as *IGDB unavailable*.
- Scan history shows a running or completed job's message as a note, alongside its current progress, instead of in the colour of a failed scan.
- PC libraries also find games IGDB lists under DOS, PC VR (SteamVR, Oculus, Meta Quest, Windows Mixed Reality), Linux or Mac: after the "PC (Microsoft Windows)" search, a second search keeps only candidates on those platforms. Day of the Tentacle, Space Quest, Lone Echo II and I Expect You To Die 2/3 were all missed before.
- Title clean-up peels bare version and date stamps: `1.04`, `2.60`, `1.4.2-3`, `1 0.2`, `1 28.6.720`, `1 14`, runs such as `1 04 22689` (the first number stays as a possible sequel), `12 12 2024`, `10 04.2023`, `(v11 06 2022)`, a misspelled "Early Acces", and "incl DLC" / "All DLC". Titles such as "Kingdom Hearts 2.5", "Fritz Chess 20" and "Pixel Ripped 1978" are unchanged.
- Roman and arabic sequel numbers score alike ("Police Quest 3" / "Police Quest III"); a folder that does not say "Remastered" (or HD, Definitive, …) prefers the original release when the remaster ties.
- A title that only adds one or two letters ("Stargaze" / "Stargazer") is held for review instead of matched.
- When IGDB has no confident match, the store fallback (Steam, GOG, Epic) no longer needs an exact title: one clear spelling variant is accepted ("8bit Adventures 2" / "8-Bit Adventures 2", "Nearmage" / "Near-Mage", "Gothic 2 Gold Edition" / "Gothic II: Gold Edition"). It is scored on the normalised titles without the subtitle boost, so a subtitled product the folder does not name stays unmatched; DLC, soundtracks, demos and similar listings never count, and two close candidates go to review. A same-named demo or DLC no longer makes an exact store title look ambiguous. Unmatched folders are retried this way on every scan.

## [1.3.1] — 2026-11-20

### Fixed

- **IGDB matching works again.** Since 1.2.0 every IGDB sign-in was refused before it left the server (the outbound address check rejected the IP it had just resolved for an allowed host), so scans silently fell back to exact store titles. Allowed hosts are now checked by name while their resolved addresses still pass every private-network and metadata check.
- An IGDB outage is no longer read as "no such game": the folder is recorded as *IGDB unavailable*, retried on the next scan, and the scan job says so, instead of being imported from a store title.
- Sequels no longer collapse onto the base game. The shortened-name retry never drops a number or roman numeral ("Myst 3 Exile" can no longer become "Myst") and is checked against IGDB only.
- A bare trailing `(12345)` in a folder name is a download catalogue number, not a Steam App ID: it is peeled and never searched. A Steam App ID is read only when labelled, e.g. `(Steam 220)`.
- Title clean-up peels `[GOG]`, `(64bit)`, trailing `win`/`gog`, trailing release-group tags, `V 2 0 0`, `1.03g`, `-1.6.8` and parenthetical release dates.
- Rescans retry folders that were left unmatched; folders you ignored, reviewed or flagged stay as they are, and a later match clears the unmatched row.
- Games identified from a Steam listing get Steam's 600×900 (2:3) library capsule as their cover, or the full-size header when a game has none, instead of the 231×87 search thumbnail that left 2:3 tiles empty.

### Added

- Scan history shows when each run started and finished, how long it took, and why folders were not added (counts per reason, linked to the unmatched list).
- `scripts/refresh_steam_covers.py` (dry run by default, `--apply` to write) gives existing store-identified games a full-size cover.

### Upgrade notes

- One migration adds `scan_jobs.finished_at`; earlier finished runs take their last progress time.
- Libraries scanned on 1.2.0–1.3.0 were identified without IGDB. Rescan them (old misses are now retried); for games already added, run the cover script or reset the catalog and scan again.

## [1.3.0] — 2026-11-19

### Added
- Browse the household library in responsive rows or visit the collection room. Use the room's desk, cover wall and lounge to explore the catalog and manage favorites. Seated mode and large reading text are saved between visits.
- Choose from ten illustrated profile portraits. Themes include coordinated artwork and controls. Art Studio can preview different compositions and reuse a completed image pack for an identical recipe.
- Review unmatched folders against ranked catalog candidates in Administration. Library search supports reordered words and common accented characters. Duplicate matching distinguishes editions, discs and revisions. Administrators can find tools by name from the rebuilt navigation.
- Check play readiness and setup details for a game before launching it.

### Fixed
- The full desktop companion can recover interrupted archive transfers and publish a completed checkpoint. Downloads validate the remote archive before reusing partial data.
- Improved keyboard focus, small-screen layouts and loading feedback across library and administration screens.
- Applying a mod profile in the desktop companion no longer fails on Windows.

### Changed
- Building from source now requires Node.js 26 (native installers, Docker image and desktop builds). Install Node.js 26 before running a native installer or upgrade.

## [1.2.3] — 2026-11-18

### Added
- `scripts/reset_admin_password.py`: an administrator locked out with no working email can reset their password on the server from a hidden prompt (`docker exec -it Oneirodex python scripts/reset_admin_password.py`). It clears any pending reset link and signs out remembered browser sessions. See [Locked out of the admin account](docs/admin/troubleshooting.md#locked-out-of-the-admin-account).

## [1.2.2] — 2026-11-18

### Fixed
- The operator credential commands (`scripts/migrate_reusable_secrets.py`, `scripts/migrate_store_credentials.py`) failed inside the image with `No module named 'oneirodex'`, and every operator database script (including the save-key migration and save audit) failed on 1.2.1 with `No module named 'psycopg'`. SQLAlchemy 2.1 picks the psycopg 3 driver for a plain `postgresql://` URL; the scripts now name the installed psycopg2 driver and find the app package on their own.

## [1.2.1] — 2026-11-18

### Removed
- The old form-post endpoints for saving a game edit (`POST /game_edit/<id>` and `POST /add_game_manual`). The admin app saves through `/api/admin/manual-identify`, which is unchanged; the pages themselves still open at the same addresses.
- The retired Flask route layer (about 26,000 lines): `oneirodex/routes_*`, the Flask-WTF forms, the Flask auth decorators and the classic page renderers. The server has answered every request from the native app since 1.2.0; this code only ran in tests. Also removed: the unused form posts `POST /scan_management`, `POST /scan_manual_folder` and `POST /link_existing_game`, 31 static scripts and images from the classic pages, and unused imports across the server.
- About 70 server functions that nothing called, or that only tests called (old zip-stream helpers, the Flask scope decorators, unused HLTB, IGDB, theme and stats helpers), and their tests.

### Changed
- Dependency updates: FastAPI 0.162, Starlette 1.10, SQLAlchemy 2.1.8, Pydantic 2.14 (with its matching core), Alembic 1.20.1, Authlib 1.9.5 and smaller Python, npm, Rust and GitHub Actions bumps. The desktop companion's launch hash no longer depends on the `sha2` crate's formatting, so its 0.11 update builds.
- Sign-in `next` addresses are checked by one shared function, which now also refuses control characters (a browser drops a tab or newline, so `/\t/evil.example` would have become `//evil.example`).

### Fixed
- A signed-in member who calls an API they lack the role for gets a 403 error everywhere. Some admin APIs used to redirect to the sign-in page instead, which the member app treated as an expired session.
- The member and admin pages carry their new-chrome marker in the HTML, so retired page headers no longer flash before the app script loads.
- While the Friends dock is open and pinned, pages reserve room for it at the bottom, so it no longer covers the end of a page.
- Signing out now also ends a sign-in that was restored from the "remember me" cookie. Before, only the browser's cookie was cleared, and a copy of it kept working until it expired.
- Server logs honour `ONEIRODEX_LOG_LEVEL` and `ONEIRODEX_LOG_JSON` again, and informational lines reach the container log. Since 1.2.0 the logging setup only ran in the unused Flask app factory.
- Recording owned games works again for launcher imports, store CSV imports and member-started store syncs. In 1.2.0 they failed with a generic error, because the code that saves each owned title asked for the database session in a way the 1.2.0 server no longer supports.
- A store CSV import that would go past the ownership safety limit answers 409 with the limit message, as the store sync does, instead of a generic 400.
- The library image preview rejects an oversized, unsupported or unreadable image with a clear message (400) instead of "Failed to process image" (500).
- An oversized cheat file answers 413 and a game at its cheat-file limit answers 409; both were reported as a generic 400.
- Rejected API tokens are logged again for operators (`api_token_auth_failed` with the reason and public prefix, never the secret). The 1.2.0 server had stopped writing that line, which made companion connection problems hard to diagnose.
- Approving a match proposal with missing fields now answers 422 with the field names, like the other library tools.
- Creating a library with a cover image through the API no longer fails with "Library name is required" when the request carries its CSRF token as a form field rather than a header. The admin pages were not affected.
- Audit events record which member acted again. Since 1.1.9 most events written by the server were stored without a user. Refused attempts to delete someone else's download request are logged as security events again.
- Replacing a game's cover (or another single image) no longer deletes the old file while another game still uses it. The new image is written durably before the database switches to it, and file names no longer include the raw game id from the address.
- The desktop command queue, per-member install states and wanted updates, mod packs, assist packs and generated theme files are now replaced in one step under a lock shared between workers. An interrupted write no longer empties the file, and running more than one worker no longer loses updates.

## [1.2.0] — 2026-11-16

### Added
- Child accounts can keep their own emulator saves for games they can currently access; other library writes stay denied.
- Desktop companion: an Installed shelf that stays available offline for the previously verified account and device, with local Play and Reveal and a notice that local files remain reachable through the operating system.
- Desktop companion: **Open full library** opens the server's own library in a separate site-only window; the API token is never placed in its address.
- API tokens page lists browser sessions with sign-out for one device or all devices.
- Support reports show a preview and the destination before anything is forwarded, and keep a local receipt.

### Changed
Read these before updating an existing install.
- Back up the database and appdata first. The first start applies ten database migrations. To go back to 1.1.9, restore that backup: 1.1.9 does start on the migrated database, but running it there is untested.
- Everyone signs in again once. Sign-ins made on 1.1.9 are not carried over to the new server-side sessions.
- The app now runs as a non-root user in every install type (`PUID`:`PGID`, default `99:100`). On the first start the container takes ownership of the library folder for that user. Game folders must be readable by it, and any other folder it writes to (for example a WebRetro cores mount) must be writable by it. `PUID=0` is refused when the database runs in a separate container.
- Installs with a separate database (the Compose stack): the old default database password `postgres` is now refused at startup. Set `ONEIRODEX_ALLOW_LEGACY_POSTGRES_PASSWORD=true` to start an existing stack, rotate the password, then turn the flag off. See [Upgrading an existing stack](docs/runbooks/docker-compose-deploy.md#upgrading-an-existing-stack). Single-container installs, including Unraid Community Apps, are not affected.
- Linked store accounts pause until stored credentials are converted. Member store sign-in tokens saved by 1.1.9 are not used until you create a credential key ring and run the conversion, and new or changed tokens and admin integration secrets cannot be saved without the key ring. Admin integration secrets already saved keep working in the meantime. See [Convert existing credentials after upgrading](docs/runbooks/docker-compose-deploy.md#convert-existing-credentials-after-upgrading).
- If save encryption is turned on, new saves need a save key ring. Saves already encrypted by 1.1.9 stay readable with the existing `SECRET_KEY`. See [Save keyring](docs/runbooks/docker-compose-deploy.md#save-keyring).
- Each member's saved states are now capped at 1024 MB in total by default (`EMULATOR_SAVES_USER_QUOTA_MB`).

### Fixed
- Cloud save slots no longer overwrite each other, and a failed write keeps the previous save. Earlier generations are retained and count toward quota.
- Deleting an account with downloads, messages, saves or other history now completes; security audit records and anonymized household messages are kept.
- Desktop companion: concurrent operations no longer lose install records; settings and lifecycle files are written atomically and write failures are shown.
- Desktop companion: game archives are checked against size and entry limits and extracted to a staging folder, so a failed install leaves the previous one intact.
- Desktop companion: launched games are tracked until they exit, including after the launcher wrapper closes and across a companion restart.
- Desktop companion: a cold start from the cached Installed shelf now reads "Offline" instead of "Not connected".
- Native installers build all five web interfaces with Node 22 and validate the current runtime. The Windows installer no longer stops at its Python check in Windows PowerShell 5.1.

### Security
- Browser sessions end after 30 days, or after 7 days without use; signing out, changing a password or disabling an account revokes them on the server.
- Stored store, indexer and operator credentials are encrypted at rest. Existing values are converted with the documented command; keep the key ring in your operator backup.
- Encrypted saves use a dedicated versioned key ring bound to owner, game, slot and generation, with a restartable rotation command.
- The VR page no longer installs a service worker, and previously cached private pages are removed.
- The command palette no longer stores recently opened titles in the browser.
- Uploaded and downloaded images are held to byte, format and dimension limits before decoding.
- Support reports are redacted before forwarding and are sent only to the configured destination after an explicit choice.
- The container image is built from digest-pinned bases with hash-locked Python and integrity-locked npm dependencies, and the publish workflow is set up to attach an SBOM and provenance. Pillow, Authlib, Vite and the Rust `zip` crate are at patched versions.
- Validate Stage E metadata links against provider-specific HTTPS hosts before rendering them as clickable admin links.
- Validate game-detail YouTube demo links by scheme and hostname before rendering provider-supplied URLs.

## [1.1.9] — 2026-10-15

### Improved
- Unify member and admin navigation, controls, tables, filters and shared icon/theme primitives across the React applications.
- Complete the static React and native FastAPI runtime transition, removing Jinja-rendered application pages while retaining existing session compatibility.
- Scrub Docker build context of user BIOS staging output so firmware and key files cannot enter shipped image layers.

### Security
- Authenticate forwarded client and origin headers against `TRUSTED_PROXY_CIDRS` before applying `TRUSTED_PROXIES` hop parsing. Supported launchers disable Uvicorn's implicit rewriting. Reverse-proxy deployments must configure the immediate proxy source IP/CIDR.
- Bind desktop path reveals to an accessible game folder; require admin authority for unmatched and unbound scan-job paths.
- Revalidate qBittorrent hardlink pipeline redirects and outbound destinations through the shared safe-request policy.

## [1.1.8] — 2026-10-08

### Improved
- Bring Auto, Manual, and Jobs together on one compact Scans page, with job actions beside the table and no Scan shortcuts in the thin top bar.
- Move RetroAchievements connection settings under Artwork & Secondary and remove duplicate Metadata & Art actions.
- Give native, standalone, and Docker startup a shared shaded Onei kaiju adventure that ends with ready or recovery art before server logs.

## [1.1.7] — 2026-10-08

### Fixed
- Invoke the EmulatorJS fetcher through Bash in Docker builds so checkout file permissions do not prevent image creation.

## [1.1.6] — 2026-10-08

### Added
- Search additional metadata providers for unmatched games and normalize storefront IDs from folder names before matching.
- Include the EmulatorJS browser player in the standard image, with an admin setting to turn it off.

### Improved
- Identify game updates and patches from folder names and offer an admin action to place them under the root game folder.
- Refresh the built-in themes, avatars, and themed navigation icons; refresh README screenshots and how-to media from the populated capture instance.
- Redesign scan-management actions and comparisons, merge scan jobs into Scan, and address the annotated admin and member layout issues.

### Fixed
- Fetch the pinned EmulatorJS release using its published 7z asset so Docker builds can include the browser player.

## [1.1.5] — 2026-10-08

### Added
- Configure RetroAchievements for the household in Admin → Integrations, including Docker and Unraid installs where operators cannot edit environment variables.

### Improved
- Give member and admin menus a consistent appearance and dismiss them when clicking outside. Reposition page actions and dropdowns, keep dashboard widgets within the page, and align admin panels around a shared layout.
- Refine library artwork sizing, browse rows, Systems and Ways to Play spacing, Help typography, and sidebar branding. VR uses available game artwork, and trailer playback sits inside a CRT bezel.

### Fixed
- Remove the unused sidebar footer box and obsolete theme selector. Prevent dashboard widgets from obscuring status text and prevent game art from stretching into the wrong aspect ratio.

## [1.1.4] — 2026-10-07

### Fixed
- Build static SPA assets on the native Docker build platform so arm64 image builds do not run npm installation under QEMU.

## [1.1.3] — 2026-10-07

### Added
- **Onei expedition terminal.** Native installers and application startup now share Onei’s full-body field-scout art, quest-log progress, and retro-future console styling.
- **Bulk local firmware install.** Admin → Emulation can upload the matching firmware files from a folder on the operator’s device, with progress and duplicate-name protection.

### Security
- **Deployment and chat storage safeguards.** Secure authentication cookies are the default across deployment templates, retained chat attachments have bounded storage, and first-admin setup rechecks state after acquiring its mutation lock.

## [1.1.2] — 2026-10-06

### Fixed
- Stream remote artwork responses with a 25 MiB cap so oversized provider downloads are rejected before they consume unbounded memory or are written to the library.
- Validate stable release tags against `VERSION` before publishing any image, and allow a Docker Hub overview permission failure to leave the independent Unraid CA template sync runnable.

## [1.1.1] — 2026-10-06

### Fixed
- **Admin library and scan workflows.** Restored the authenticated server-folder picker, centered the first-library state, moved queue and invite actions into the top bar, and tightened Library & Matching, installed themes, and whitelist layouts.
- **Admin Help and loading feedback.** Admin Help now uses the member Help page; loading slates display an animated progress indicator. Removed obsolete SMTP / IGDB moved-page banners.
- **Unraid release discovery.** Keep the CA template synchronized with each stable release while publishing versioned and latest Docker images.
- **Persistent artwork paths.** Docker and Unraid now derive `IMAGE_SAVE_PATH` from the mounted library directory, so the dashboard no longer reports the image path missing and generated/downloaded art stays on appdata. The CA template also exposes the optional LAN AI-art settings.
- **Member VR navigation.** VR filters now use the shared thin header navigation, keeping the page controls visible without adding another toolbar to the content.

## [1.1.0] — 2026-10-06

### Added
- **First-run onboarding and library creation.** Setup now guides admins through optional API connections and creation of the first library; library creation is restored as a supported flow.
- **Admin experience refresh.** Image queue, Library & Matching, Play & Emulation, scan management, and newsletter pages were rebuilt to match the current interface and remain usable without SMTP. Discover cards and discount/news artwork now follow their intended layouts; free games are excluded from discount rows.

### Security
- **Archive and remote-feed limits.** ROM extraction has a shared 64 GiB expansion ceiling and cleans temporary files on failure; remote metadata feeds are streamed with response and record limits.
- **Release publishing guard.** Manual Docker publishing is restricted to `main`; `latest` is published only from `main` or a version tag.

### Fixed
- **Unraid setup defaults.** The CA template supplies the persistent library path; optional ClamAV settings are documented without enabling scanning unless its sidecar is configured.

### Fixed
- **Admin protection:** deleting the only active admin is refused, including when that admin attempts to delete their own account.
- **Database time zone:** PostgreSQL connections now use UTC across Flask, CLI, and migration entry points; embedded PostgreSQL servers also start in UTC. Existing timestamps already shifted by older local-time settings are left as stored and are not migrated.
- **Registration, password, and SSO:** mixed-case confirmation links resolve correctly, registration links use the configured or trusted public origin, password changes require the current password, and edited OIDC settings replace the registered client.
- **Live updates and shutdown:** SSE subscribers use async queues without consuming Uvicorn's worker executor; ASGI lifespan shutdown stops workers, with Uvicorn's graceful wait controlled by `UVICORN_GRACEFUL_TIMEOUT` (default 5 seconds).
- **Rate limits, newsletters, and event logs:** expired login buckets are pruned and capped, newsletter delivery tests and handling use the boolean email API, and affected audit events pass metadata by keyword.
- **Installers and plugins:** Linux/macOS/Windows installers preserve an existing `SECRET_KEY` and back up `.env` even with force; Linux DB credentials stay synchronized and `pg_hba.conf` rules are idempotent. Save-path plugin status is isolated from store-notification failures.
- **Cheats and scans:** child accounts can read but cannot mutate `.cht` cheats; update-scan errors no longer expose exception text, and concurrent scan starts yield only to an older busy row.
- **Email copy:** password reset email and confirmation page use plain Oneirodex wording.

### Security
- **CI permissions and dependencies:** test and desktop workflows default to `contents: read`; third-party actions are pinned to verified commit SHAs. Docker image publishing now depends on the reusable CI workflow.

### Changed
- **Time and shutdown compatibility:** already-shifted database rows are intentionally not rewritten; new PostgreSQL timestamps use UTC. `UVICORN_GRACEFUL_TIMEOUT` sets the server's graceful-shutdown wait and defaults to 5 seconds.
- **GitHub owner update:** source, support, installer, and published links now use `cephyrixzyth/oneirodex`.

### Changed
- **Docker Hub image is `cephyrixzyth/oneirodex`.** The Unraid Community Apps template, `docker-compose.single.yml`, `ca_profile.xml`, env examples, and runbooks now use the publishable image path. Set the repository variable `DOCKERHUB_USERNAME` to `cephyrixzyth` (and the `DOCKERHUB_TOKEN` secret) for the publish workflow. GitHub links and `SUPPORT_GITHUB_REPO` use the current repository owner.

## [1.0.1] — 2026-10-03

### Added
- **Unraid Community Apps profile.** `ca_profile.xml` at the repository root (a non-empty `<Profile>` with repository overview and support information, plus icon and web page), with a test that keeps it and the container template valid.

### Changed
- **Desktop releases.** `desktop-build.yml` gained a `release` job: a `v*` tag push, or a manual run with `release_tag`, attaches all six installers (full + thin × Windows, macOS, Linux) to that GitHub release. Until now the installers were only workflow artifacts and no workflow touched a release.
- **Admin navigation.** Settings and Integrations unfold in the left rail into four icon sub-sections each; the pages inside a sub-section are icon buttons in the top bar. Every admin rail sub-link now has an icon (24 new shared glyphs). The Integrations hub is rebuilt as the same grouped rows as Settings, Arr moved to Integrations → Acquisition, the Support inbox lives only under Users, and the command palette is built from the same lists. Nine hand-built admin pages now use the shared `Page` shell and one panel class. See [admin/navigation.md](docs/admin/navigation.md).
- **Admin widget boards (Dashboard, Ops):** edge and corner resize, S/M/L/Full presets, keyboard move/resize, pin to lock a widget in place, hide, and an **Add widget** menu; metric tiles grow to fit wrapped text. New optional Dashboard widgets: CPU, Memory, Unmatched folders, Active scan jobs.

### Added
- **Scan and identify fixes from a real library export.** Standalone update/patch folders (`<Game> update 1.0.7.0 - 1.0.8.0`, `Update_from_vX_to_vY`, `Unofficial Patch`) are no longer imported as games: one was imported *as* the game (so the real folder was flagged a duplicate of its own update) and `Alan Wake 2 update …` was imported as Alan Wake; they now go to Unmatched as update packages (`(Incl. Update N)` full releases still import). **A hand-picked Steam match now brings Steam's content** — genres, developer, publisher, release date, modes, cover and system requirements — where it used to bring the name only; IGDB-identified games that have a Steam App ID get the same full mapping. Store-title matching survives how stores print titles (™/®, apostrophes, colons, accents, `&`, a leading *The*), so `Assassins Creed Rogue` finds `Assassin's Creed Rogue` (still exact-after-normalisation and unique-hit only: sequels and editions do not match). `fetch_steam_data` no longer attaches the *first* Steam hit when nothing matches exactly (it gave Baldur's Gate 2 the data and App ID of Dark Alliance). The Steam fetch retries rate limits and says why it failed. GOG, Epic and itch search hits keep the developer, publisher, genres and release date their endpoints return, so the built-in sources can fill the core fields without an API key.
- **Free-ROM fetcher**: `archive: zip` and `sha256:` manifest fields; Atari Lynx and Virtual Boy demos from Zophar's Public Domain list; the README reviews each ROM source (and why Internet Arcade and MyAbandonware are excluded).
- **Single-container install with the database built in.** With no `DATABASE_URL`, the image starts its own PostgreSQL 17 (127.0.0.1 only, scram, generated password and `SECRET_KEY`) inside `/config` and stops it cleanly after the app; the Compose stack with a separate `db` service is unchanged. New `docker-compose.single.yml`, an Unraid Community Apps template (`unraid/oneirodex.xml`), a tag-triggered multi-arch publish workflow (GHCR, plus Docker Hub when credentials exist) and a [runbook](docs/runbooks/unraid-community-apps.md) with the submission checklist. Written, not yet built or run.
- **Matcher triage script** (`scripts/match_triage.py`). Replays the scan's name cleaning over an export of the Unmatched list (text or CSV) and buckets each folder by what is still left in the cleaned label — unbalanced brackets, versions, update/build notes, DLC notes, language tags, release-group tails, platform words — so the biggest cleaning gap is a count, not a guess. Offline and read-only (no database, no network); `--groups` strips release groups the database would. A name that comes out clean and still did not match is a catalogue or scoring problem instead.
- **Bring a library in from another launcher, and sync every store at once.** Store sync now has a launcher import framework (`utils/launcher_imports.py`): one `LauncherFormat` per launcher (name, the `store` its rows are recorded under, a sniffer and a parser), so a launcher with an export is one entry, not a new pipeline. Playnite, **Heroic** (`legendary_library.json`, `gog_library.json`, `nile_library.json`, sideload), **Lutris** (`lutris -l -j`), **GOG Galaxy** (community JSON exports) and a generic CSV are in. `POST /api/imports/launcher` (file or JSON, optional `launcher` hint, otherwise detected) records ownership only — never downloads — and goes through `upsert_owned_title`: re-importing refreshes names and never overwrites a reviewed match, and a name alone never auto-links (unmatched titles land in the review queue). `GET /api/imports/launchers` lists the formats; the four new sources appear as import-only providers. **Sync all stores** (`POST /api/ownership/sync-all`, `utils/store_sync_all.py`) runs each linked store as its own recorded job, so one store failing is reported against that store and does not stop the rest; unlinked or not-opted-in stores come back as `skipped` with a reason. The store list gets a **Sync all stores** button and per-launcher import labels. Plan and the path to more launchers: [`docs/dev/launcher-import-plan.md`](docs/dev/launcher-import-plan.md).
- **Store connections you can see and repair** (LIB-02 / LIB-04). Members link stores from one shared card set (first run and Settings): each card says what is linked, which sign-in it uses, when it last synced and why it failed, with *Sync now* and *Stop* per store. Syncs run as per-member jobs (`store_sync_jobs`, Alembic `a7c1d9e2f3b4`) with one running slot per store, cooperative cancel and stale jobs marked interrupted. **Ownership review** lets a member accept, change or undo a match (reversible decisions, Alembic `d4e5f6a7b8c9`), the catalog gains owned / store / review filters, and Admin → **Store connections** shows every member's state without ever showing credentials, account IDs or title lists.
- **Standalone install, preview** (ADR 0011, DESK-04). `python -m oneirodex_standalone --pg-home <bundle>` runs the normal server against a PostgreSQL 17 it starts in your user account: no admin rights, no service, `127.0.0.1` only, generated secrets in an owner-only `standalone.json`, crash restart and clean stop. Everything the server writes goes to the data folder (`ONEIRODEX_LIBRARY_DIR`), so the install folder can be read-only. Proven end to end on Linux and on a real Windows 11 machine; on Windows the database and server end with the launcher even when it is killed outright (a job object), and recover on the next start. macOS is not called supported until it runs on a real machine.
- **Move a standalone install to a household server** (DESK-05). `python -m oneirodex_standalone export` writes a move folder and prints its fingerprint; `import --expect <fingerprint>` restores it into an empty server database, copies members' files, rewrites machine paths (Windows to Linux included), re-encrypts encrypted saves for the server's key and verifies the result row for row. Rollback is dropping the target. [Runbook](docs/runbooks/standalone-move.md).
- **Surprise me on Discover** (INSP-4b, H-I). One title drawn from the **top twelve** of your own taste ranking — not the whole library, which is a coin toss that mostly lands on things nobody wanted, and not the single best match, which is the same answer every time. **Another** moves on without repeating what you were just shown. Your strongest genres, read from the stored taste profile, sit beside it as chips to steer the draw. Anything you have favourited, played or marked **Won’t play** is never offered. Nothing is drawn until you ask, and pressing the button is **not** read as a taste signal — treating it as one would teach the profile that you like whatever the dice showed. A member with no profile yet still gets a pick, labelled honestly as *well regarded* rather than *picked from what you play*. `GET /api/discover/surprise`.
- **Smart collections** (INSP-29, H-I). A saved filter can now tick **Show on Collections** and appear as a shelf beside the hand-made ones — held together by its question rather than by a list of games, so it keeps up as the library grows. It is the *same row* as the saved filter (`SavedFilter.is_collection`), not a second kind of thing to build and keep in step. Opening one links into the catalog with the tree applied, which needed `LibraryApp` to learn `filter_tree` as a URL param — its query parsing is an allow-list, so without that the link would have opened on an unfiltered library and looked like the collection held everything. The section renders nothing at all until a member makes one.
- **A Build tile on Admin → Dashboard and Admin → Ops.** After a deploy there was no way to confirm from inside the product that the running code was the code that shipped: the version was a literal in `__init__.py` while a tracked `VERSION` file held the same string and nothing read it, the Alembic revision was never read back (only the table’s *existence* was checked), and no commit or build time reached the process at all — the image tag was the only build identity and it is not readable from inside the container. The tile now answers it: version, the commit and date the image was built from, the schema revision **compared against the one this code expects**, and the themes generator. The comparison is the point — a revision on its own is a hex string nobody can check by eye, while *migration pending* is an answer. `VERSION` is now the single source for the version (a test asserts the two agree), `scripts/ops/unraid_ship_update_now.py` stamps the deploying commit through a new Dockerfile `ARG`, and **an unstamped image reads *no build stamp* rather than inventing one**. Every field degrades to `null` without taking the Ops poll down, the contract the GPU tile already set.
- **A filter builder in the catalog** (INSP-3, H-I — the UI half). Under the Signals chips, **Build a filter** opens a small editor for the nested tree the backend already compiles: rows grouped as **All of** / **Any of** / **None of**, nesting allowed, with a live count of how many titles match and **Save** to keep it under a name. Applying one is a *conjunct beside* the chips, never a replacement. The field list is served from the backend registry rather than copied into the SPA, so the builder can only ever offer what the chip row already offers and cannot go stale. A flag row is **Yes / No**, not a checkbox, because a false flag means *not this* on the server and an unticked box would read as *ignore this*. When the server refuses a tree it names the offending node, and the builder outlines **that row** instead of putting "invalid filter" above a form with fifteen of them.
- **Filters that can say "or"** (INSP-3, H-I). The chip row can only ever mean *and* — tick three chips and you get titles matching all three — so a question like *VR titles that are behind, or anything imported this fortnight* had no expression at all. Filters are now a nested AND / OR / NOT tree (`utils/filter_tree.py`), and a member can **name and save one**: `GET|POST /api/filters/saved`, `PUT|DELETE /api/filters/saved/<id>`, `POST /api/filters/preview` for a live count as the filter is built, and `GET /api/filters/fields` for what a builder may offer. Saved rows are per-member (Alembic `c3d4e5f6a7b8`) — one person narrowing their own view does not change anyone else’s — and carry `is_collection`, which is what will make the same row a smart collection. **A tree can only name the fields the chips already offer**, and both faces compile through one registry, so the tree cannot reach a column the chip row cannot and the two cannot drift apart; shape is bounded at 6 deep and 60 parts. A tree we will not run comes back as a 400 naming the offending part rather than being quietly dropped, because ignoring a filter hands back the whole library and lets it read as the answer. Negation folds away SQL’s third value: *not behind* includes the titles the field was never set on, which plain `NOT (x IN (...))` silently excludes.
- **BYO VR runtime runbook** (INSP-41 / VR-XR-1…4, H3b). `docs/runbooks/vr-byo-runtime.md`: the four layers a headset seat needs around Oneirodex — OpenXR runtime, OpenVR adapter, streamer, tweaks — which fills each on Windows and Linux, the wired USB-NCM link for a Quest-class headset (0.7 ms RTT / ~756 Mbps measured) step by step, and upscaler / foveation as documentation only. Cites the Linux VR wiki instead of restating it. Oneirodex ships, installs and injects none of it; docs index, FAQ and README rows added.
- **An arcade play path, opt-in** (INSP-43, H4b). Admin → Emulators can now pick an arcade core from `ARCADE_COMPANION_CORES` — deliberately *not* through `platform_emulator_mapping`, which stays empty because ARCADE is a locked, no-WASM platform and a mapped core is what would make a browser session look possible — and **choosing a core is what lifts the catalog-only lock**: until then the arcade shelf still reads *catalogue*, because promising Play with no core chosen would be a lie (every other locked platform stays locked). `Game.input_family` (`joystick` / `spinner` / `lightgun` / `trackball`, Alembic `b2c3d4e5f6a7`) says how the cabinet was driven; `PATCH /api/games/<uuid>/input_family` (librarian, `validate_body`) sets it, `game_card_flags` carries it, and the desktop companion appends the matching RetroArch input remap on launch. No ROMs, no MAME sets, no file paths.
- **A BYO notification bus** (INSP-6, H4d). `utils/notification_bus.py` fans the alerts you already get in-app out to an **Apprise API** server (`NOTIFY_APPRISE_URLS`) and/or an **ntfy** topic (`NOTIFY_NTFY_URL`) through `safe_request`: one event per admin alert, riding the existing `admin_notify_*` flags; social kinds (friend requests, mentions, DMs, free games) only when `NOTIFY_SOCIAL_TO_BUS=true` and the member's own preference allows. `POST /api/admin/notify-bus/test` sends one test event and says what was delivered. Plugins `notify.apprise` / `notify.ntfy` and an Integrations row. Nothing bundled; a dead endpoint is logged and never breaks the in-app notice.
- **A headset record per title** (INSP-40, H3a). `GameVrProfile` — one row per (game, kind): `native` / `injector` / `flat`, the runtime side (`openxr` / `openvr`), the community **profile page** URL (http(s) only; files and paths are refused) and a note. `vr_compat` derives from the rows when a librarian did not set it, the `/vr` hub and its filters admit profile-backed titles, and the details VR line adds the runtime and a *Community profile page* link; librarians get *Add / Edit headset record*. `GET|PUT|DELETE /api/games/<uuid>/vr_profiles[/<kind>]` with `validate_body`. Alembic `a1b2c3d4e5f6`. A record and a link — never a shim.
- **Xbox and PlayStation ownership registers — unofficial, opt-in, register-only** (INSP-42, H4a). `store_ownership_xbox.py` (xbox-webapi title history) and `store_ownership_psn.py` (psnawp title stats) on the per-store pattern: connect / disconnect / sync / CSV routes with validated bodies, IDs and names into the register, a 401 fails closed with one sentence. CSV import always works; **live sync is off by default** — `ENABLE_UNOFFICIAL_STORE_SYNC=xbox,psn` opts a store in (decision G5), and the optional clients live in the new `requirements-optional.txt`, imported lazily, so the plugin and Integrations rows read *disabled* / *available* / *configured* truthfully. `store_sync_mode()` promotes the two to `live` only while opted in and the poller enrols them the same way; the ownership summary carries `unofficial` / `opt_in` per store so the page says *snapshot* honestly. Ownership page gains the two cards. Nothing downloads; Nintendo stays CSV.
- **Assists links in the companion overlay** (INSP-45 under the cheats ruling's Option A, H4f). An assist pack can carry `overlay_links` — maps, guides, clips, a wiki — validated as **http(s) pages only** (`@validate_body`; a `file:` URL or unknown kind is refused), and every PC title gets a PCGamingWiki deep link even with no pack. The stay-open Friends window shows them for the game on screen: the desktop companion passes the last launched title as `?game=<uuid>`. Links beside the game — **no memory access, no injection, nothing read from the running process**. `get_json` baseline 100 → 99.
- **Mod compat gate, dependencies, update discovery, download integrity** (INSP-38/39, H2e). A row can `requires` other rows (the companion stages them first, whatever the load order); `GET …/mods` reports `loader_conflicts` — enabled rows whose loader disagrees with the pack default — the panel says *Loader mismatch* and the companion refuses to apply that set until the rows or the default agree. The catalogue drawer marks hits already tracked (by source URL) with **update: vX** when the registry is newer and offers *Mark updated*; Thunderstore hits carry `dependencies` and *Add with N needed* files them in one action. The companion refuses an empty or `Content-Length`-short download before writing it and re-stages on the next apply.
- **Save location on PC details pages** (INSP-1 PC half, H4e). `utils/save_paths.py` wraps the community save-location manifest — one keyless fetch a day, a compact JSON index built beside it so no request parses the YAML — and answers by Steam id, then exact name, PC shelves only; `None` when silent. The details facts grid gains **Save location** with one templated path per OS and, with the companion online, **Open save folder**: the companion expands `<winAppData>`-class placeholders for its own PC and refuses when one is unknown there. Plugin `compat.save_paths`, Integrations row, `ENABLE_SAVE_PATHS`. The folder, not a backup — nothing is synced or copied.
- **Mod profiles and a shareable code** (INSP-37, H2d). A game's pack holds named sets of tracked mods; **Activate** is the one-click enable set — the profile's rows on, every other row off — which is what the companion's next *Apply mods* stages (its result now names the profile). **Copy code** gives `od-mod:` + base64url JSON (name, default loader, each mod's name / version / loader / source page — never a file); importing it on another game matches what that game already tracks (by id, then source URL) and lists the rest as *missing* instead of inventing rows. `utils/game_mod_profiles.py`, six routes under `/api/games/<uuid>/mods/profiles` (writes librarian, export readable by members), `ModProfiles.tsx` under the Mods panel. JSON pack, no migration.
- **GameBanana and Nexus Mods in the catalogue drawer** (INSP-22, H2c). GameBanana (keyless, rate-limited: the game's mod feed, filtered by name) and Nexus Mods (**browse only** — trending then latest for the game's domain, behind a personal `NEXUS_API_KEY` the operator places; its terms forbid third-party download automation and nothing here downloads). Without the key the Nexus tab says so instead of returning nothing; plugin and Integrations rows read *available* until the key exists. CurseForge stays *declined*.
- **A GPU tile on Admin → Ops** (INSP-44 / MISS-OPS-3, H4c). `system_stats.get_gpu_usage()` reads NVIDIA's own management library when the optional `pynvml` package and a device exist, else a **BYO sensor reader** on a household PC — LibreHardwareMonitor / HWiNFO-class JSON at `TELEMETRY_READER_URL`, polled read-only through `safe_request` with a generous parser — and returns `None` when neither answers; the tile then reads *n/a* with *no NVML or reader* as the hint, otherwise the first GPU's load, name, VRAM, temperature and source. **Nothing bundled, no sensor tool, no kernel driver.** The touched `system_stats` functions moved `print()` → `logger` (print baseline 591 → 587).
- **A Mods panel on the details page, with a read-only catalogue browse** (INSP-22, H2b). Everyone sees the tracked mod list (name, version, loader, source); a librarian gets the pack's default loader, an add form and **Browse catalogue** — Thunderstore (BepInEx / MelonLoader communities) and Modrinth (Minecraft), both keyless, through `utils/mod_catalog/` and `GET /api/games/<uuid>/mods/catalog?source=`. A hit is a name, a version, the loader it needs and the registry page; *Add to list* records that page as `source_url`. The answer is `ok` with hits or `unavailable` with `hits: null` and a note — never a silent `[]`. Plugins `mods.catalog.*` and Integrations rows, with CurseForge listed as *declined* on its API terms. `ENABLE_MOD_CATALOG` (default on). Nothing downloads.
- **Mods say which loader they need** (INSP-36, H2a). Each tracked mod row carries `loader` (`bepinex`, `melonloader`, `smapi`, `lovely`, `forge`, `fabric`, `quilt`, `neoforge`, `manual`, `none` suggested; any slug kept) and the pack a `default_loader` rows inherit — `PATCH /api/games/<uuid>/mods/pack`, or on the bulk `PUT`. The mods API bodies are now validated (`422` on unknown fields; three `get_json` sites retired, baseline 103 → 100). The desktop companion reads the loader into its apply result — *Needs BepInEx installed — not managed here* — and installs nothing. No migration: the pack is JSON.
- **Anti-cheat on the details page** (INSP-35, H1e — and gate 2 for the cheats policy's Option B). A PC title the community anti-cheat list knows gets an *Anti-cheat* fact: Supported / Running / Planned / Broken / Denied, the anti-cheat's name, and a link to the report page, worded as *community reports* never a guarantee. `utils/anticheat_compat.py` fetches the public list once a day (keyless, through `safe_request`) into `static/library/anticheat/` and answers from that cache only — a details page never waits on the network, and a title the list does not know shows nothing. `game_card_flags` emits `anticheat`; plugin `compat.anticheat` and an Integrations row say whether the first fetch has landed. `ENABLE_ANTICHEAT_COMPAT` (default on).
- **DAT repair preview, a dry run** (INSP-24, H1f). Admin → ROM reference sets gains **Preview repairs**: for one platform (one region's set or all of them) it sorts every owned file against the set — hash matches under another name (rename candidates, with the set's name), names that match under another hash (bad dump / revision / header), clone-named files with whether the parent is owned, and files the set never listed — plus counts of verified and not-yet-hashed files. `POST /api/reference-sets/repair-preview` (admin, `validate_body`, `api_ok`) in `utils/set_repair.py`; a `mame` set never proposes renames (its files are named by machine short name). Report only: nothing is renamed, moved or marked.
- **An agreement floor before auto-import** (H1d, the pass-8 finding). `IDENTIFY_AGREEMENT_MIN` (default 1 — today's behaviour) says how many sources must name a title before the scan creates a game: IGDB counts one, each agreeing catalogue row one more. At 2, a title only IGDB named goes to Review with `insufficient_agreement` and a proposal sidecar that says how many agreed, instead of importing. One decision point in `scan_identify`, beside the existing catalogue-disagreement branch; the scan tests are the net.
- **Keyless hash identify for console ROMs** (INSP-31, H1a). After an IGDB miss *and* a local-DAT miss, the file's own CRC/MD5/SHA1 (outer, then inner dumps) are asked of a community hash-lookup service (`HASH_IDENTIFY_BASE_URL`, default hasheous.org; no account). A named answer creates the same custom-range Game a DAT hit would, with a summary naming the service, the digest that matched and the proxied IGDB id; every miss, error or unparseable body is a plain miss. Identity only — never enrichment, never a download; every call through the SSRF-guarded client; off under pytest. New switch under Integrations → Metadata (`hash_identify`, default on), plugin + inventory rows. `GENERATOR_VERSION` 40 → 41 because the switch's handler lives on the themes volume.
- **One game, one ROM** (INSP-5 / 1G1R, H1c). Reference-set entries carry the DAT's `cloneof` parent (`ReferenceSetEntry.parent_name`, Alembic `f1a2b3c4d5e6`); set completion counts parents only, so a MAME set with forty clones of one game counts it once; when a DAT lists a title for several regions the kept row is the preferred region (USA → EUR → JPN …), not the first listed. The Unmatched *Duplicate* glance says *Reference DAT lists this dump as a clone of a game already in the library* (`clone_of`) when that is what happened — advisory only, nothing is marked or deleted on it.
- **TOSEC and MAME reference sets** (INSP-34, H1b). `tosec` and `mame` join `nointro` / `redump` as DAT sources, so home-computer and arcade shelves get set completion and hash identify. TOSEC's `(1991)(Publisher)(EU)[cr Group]` groups peel to the title with the scanner's own rules; MAME `-listxml` machines and softlist `software` entries are titled by `<description>` (the set id stays the attribute), and nested `<part>/<dataarea>/<rom>` hashes are read. No new platform enum — `ARCADE` is the platform. Same replace-on-upload, same ambiguity rule (a CRC shared by clone sets never auto-creates).
- **Ways to play → In a headset** (VR-L4b / VR-FILTER, the UI half of rider R3). Three rows — *Plays in VR*, *VR via community profile*, *Plays flat* — each a deep link and nothing more: a community profile is named and linked, never shipped, installed or pointed at as a file. The details page carries the same line under the play row; the `/vr` hub now admits librarian-stored `native_vr` / `injector_profile` titles (a stored `flat` removes one), filters with `?vr_compat=`, and marks community-profile cards; the VR badge says which. `controllers-and-vr.md` gains a PSVR2-on-PC walk-through and the README's VR line says what the headset path actually is.
- **Ops → Companions has a device list** (TC-4). `GET /admin/api/ops/devices` returns every companion, thin seat or browser shell that has sent a heartbeat — kind, name, member, version, last seen — with `online` judged on the same 3-minute window as the tile, and the Ops page renders it under the by-kind table. FAQ, troubleshooting and the thin-client guide say where a seat appears and why it might not.
- **`vr_compat` beside `is_vr`** (rider R3). Every card and details payload says how a title plays in VR: `native_vr` (derived from the VR perspective unless a librarian set otherwise), `injector_profile`, `flat`, or unknown — never a guessed `flat`. Librarians set it with `PATCH /api/games/<uuid>/vr_compat` (`VrCompatBody`, `null` clears); Library filters take `?vr_compat=`, where `native_vr` also admits derived VR so the filter and the badge agree. Alembic `e5f6a7b8c9d0`. Catalogue data only — nothing here ships, installs or points at a shim.

### Fixed
- **"Won’t play" now means something** (INSP-4, with INSP-21 folded in). The status has been recordable on every tile for a long time and **nothing read it** — a member could say no to a game and Discover would keep offering it, which looks like not listening. Titles marked Won’t play are now excluded from the personal recommendation rows, per member. Two smaller holes closed with it: the multi-select bar could set four of the five statuses and **silently refused the fifth** (it was missing from the batch allow-list), and the vocabulary itself was spelled out as literals in four backend modules and two SPA files, which is how they drifted apart — it now has one definition in `utils/play_status.py`. Deliberately narrow: one "won’t play" suppresses **that title only** and is not read as evidence against its genre, because letting a single click reweigh every facet it touches would quietly narrow the shelves.
- **Save states never reached the server, and the ones that did could not be loaded** — the other half of the same report (*"the badge doesnt update and loading manually does not load the save state"*), reproduced in the browser against the live box. Two faults. **One:** the play room is a static file under `/static`, so its `<meta name="csrf-token">` is never rendered and the CSRF cookie is `HttpOnly` — the room had no token to send, and every upload and delete it attempted came back *"The CSRF token is missing"*. The saves listing now hands the room a token (same exposure as the SPA’s rendered meta: login required, same-origin, no CORS anywhere in the app), and the room remembers it. **Two:** RetroArch writes a state’s 8-byte RZIP header at once and compresses the payload over the next second or three, while webretro copies the file into IndexedDB from its write callback — so a read taken straight after the save command returns the header alone, and the bridge accepted the first non-empty read. Measured live: the first export returned **9 bytes** of a 741-byte state. The export now reads the file being written in preference to the cached copy and retries until the size stops growing and is big enough to be a state (~0.6 s on a warm core). Verified end to end afterwards: *Sync now* stored 741 bytes, *Load* restored them into the core, *Delete* worked for the first time. The `?v=` shell cache key moved to `save-states-4`, without which none of this reaches a member who has played before.
- **NeoGeo CD (and any RAR5) ROMs would not play** — reported on the Human Queue, reproduced on the box. Three faults in a row: the 7-Zip in the image *lists* a RAR5 it cannot decompress (28 zero-byte files, *Unsupported Method*); the extractor assumed the tool that listed could also extract, so bsdtar — which decodes the archive perfectly — was never reached; and bsdtar could not be handed the member anyway, because ROM names like `[!][NGCD-058]` are glob character classes to it. Now: the listing tool is tried and then the other one, a zero-byte result counts as a failed decode (and the husk is deleted so it cannot be cached), member names reach bsdtar backslash-escaped so an exact name matches literally instead of reading as a character class; and a short `rarfile` read is refused instead of writing half a ROM. A damaged member no longer costs the whole rip: bsdtar stops the entire run on a CRC error, so one bad audio track in a 34-track CD image used to hide the `.cue` sitting at member 34 — the extractor now drops the member bsdtar named, asks again for the rest, and logs which track was damaged. The rar path also stopped reporting a generic *Failed to read rar archive* over the top of the CLI’s actual diagnosis, which is what made this look for months like a missing unrar tool. New `scripts/ops/playability_report.py` answers the rest of the report — *"we should run a test for each system that has games in our library"* — by opening one real file per platform through the play route’s own resolver.
- **The Thunderstore catalogue could never find a community.** Its community list is paginated at 100 and Oneirodex read only the first page, so *Browse catalogue* answered *no data* for Risk of Rain 2, Valheim and Lethal Company — titles the registry certainly knows. It now follows the `pagination.next_link` cursor (capped at 20 pages). Found by calling the source live from the box after the deploy, not from reading it.
- **Librarian controls on a details page could never appear.** The page has read `game.can_edit` since the PC cheats panel shipped — and the details payload never sent the field, so the cheats form, the new Mods panel and the headset-record editor were all gated on `undefined`. The payload now emits `can_edit` (librarian or above, the same rule the routes behind those controls apply); `is_admin` is unchanged. Found by reading the live page after the H2–H4 deploy: the API answered with mod and save data the page would not show.
- **Lazy member pages no longer blank the SPA.** `/chat`, `/calendar`, `/ways-to-play` and every other lazily loaded route that reads `useViewer()` / `useShellConfig()` threw *must be used within a Provider* and unmounted the app. Cause: `dist_asset` versioned the module `<script>` with `?v=`, while the route chunks import the entry by its bare path — two URLs, two module instances, two copies of every React context. The JS entry is now linked bare (its freshness already comes from `asgi.py` serving unhashed `static/dist/` files `no-cache`); the stylesheet keeps its token. Regression test in `test_theme_asset.py`.
- **A thin seat is never offered a companion action it cannot finish** (TC-3, the rest of UID-061). Beyond the action bar and Big Picture, the Versions, Translations and Extras sections, the Updates page, the open-path dialog and the Ways-to-play companion card used to show *Apply with companion* / per-update *Download* / *Open in file explorer* whenever the member's companion happened to be online somewhere. On `?seat=thin` they now say the work happens on the desktop companion (`seatCanUseCompanion()`, one `ThinSeatNote`), the open-path dialog copies the path instead of queuing, and the Guide link stays.
- **vitest 3.2.7 → 4.1.11 in every workspace** (GHSA-82fw-gwwq-j7x9, `@vitest/mocker` redirect-mock path traversal; Dependabot alerts 1 and 3–9). One lockfile change for all six packages; vite stays 6.4.3. Every suite is unchanged under vitest 4: shared 125 · api-client 51 · ops-glance 6 · admin 382 · desktop 124 · member 1,017. The remaining alert (`glib` 0.18 in the desktop `Cargo.lock`, Linux target only) is pinned by tauri 2.11.5 → gtk 0.18 and has no upstream fix; dismissed with that reason.
- **The admin app's TypeScript was never linted.** `eslint.config.js` listed `shared`, `ops-glance` and `member-app` under the typescript-eslint block and not `admin-app`, so `npm run lint` — and the CI lint job — checked only the admin app's `.js` test files since its TS conversion. Added; it surfaced three dead bindings (fixed) and two `useMemo` dependency warnings in `DashboardPage` / `OpsPage` (left for their decomposition).
- The image build type-checks SPA source only (`tsconfig.build.json`). After every test file became TypeScript, the Docker build's `tsc --noEmit` also checked tests — and `cssTokenLint.test.ts` imports `scripts/css-token-lint.mjs`, which the build context deliberately does not stage, so `compose up --build` failed on the box. Tests are still type-checked by CI's `typecheck` jobs.

### Changed
- **Docs have an Archive status.** Every doc under `docs/` carries `> **Doc status:** Active | Reference | Archive`; finished or superseded docs live in per-area `archive/` folders (`docs/dev/archive`, `docs/superpowers/archive`) with an index, and agents skip them unless directed. Convention in [docs/README.md](docs/README.md#doc-status). The 2026-09-16 failure list and older harness notes moved to `docs/dev/archive/`.
- **README and docs media rebuilt from a live capture instance.** A new README (section headers and feature cards drawn from the theme's own tokens and the shared rail icons, a composited hero, a screens gallery, a how-to gallery), **49 fresh stills** across every member and admin surface, and **20 narrated how-to videos** (AI voice via `edge-tts`, in-page captions, WebVTT tracks, transcripts, poster frames) replacing the ten silent clips. Five scripts make it repeatable: `scripts/serve_capture.py` stands a throwaway capture instance up in one command, `capture_common.py` holds the health gate and the title card, `capture_docs_media.py` and `capture_howto_videos.py` shoot against it, and `render_readme_art.py` draws the hero, banners, cards and poster tiles. A still whose page errors, comes up empty or loads unstyled is skipped and exits non-zero; a clip whose subject step the UI cannot perform writes no file at all. Recipe and gates: [CAPTURE.md](docs/assets/readme/CAPTURE.md).
- **Six system-family theme presets** (`GENERATOR_VERSION` 39 → 40). A third picker group, *System families*, between the decade rooms and the colour cabinets: Cartridge red, Disc-tray blue, Signal green, Deep blue 16-bit, Woodgrain amber, Terminal teal — the shell language of one console family each (red-trimmed grey shell, blue LED, green ring, blue stripe, woodgrain and silver switches, teal phosphor), in the era room that family lived in, with its own icon pack and geometry. Names and copy describe the look, never a maker. Existing presets are byte-identical; the bump is what makes **Reset Themes** install the six new folders. E1 from `theme-art-direction.md` closed.
- **One platform-family table.** `FAMILY_BY_PLATFORM`, `FAMILY_META` and `platformFamily()` moved to `@oneirodex/ui` (`frontend/shared/src/platformSkins.ts`); the member and admin copies had drifted (`pc` accent, null semantics). Each app keeps its thin wrapper — member returns `null` for an unknown platform, Art Studio previews fall back to the system green — so no behaviour changed, only the source of truth.
- **The decade rooms and system-family packs draw their own rail glyphs** (E4, second half). Eight destinations — discover, library, systems, downloads, favorites, collections, playtime, chat — are redrawn in three hands: stepped 1-bit *pixel* for the 80s den and the arcade, thick *rounded* toy-plastic for the 90s rooms, thin-diagonal *angular* for the 2000s media centre and the desk. `RailIcon` picks the room's hand from `<html data-theme data-era>` and falls back to the shared drawing for any other glyph; colour cabinets and the default theme are unchanged. SPA code only — no theme-volume change.
- **Admin › Emulators is one React page.** `EmulatorsPage` owns the preferred-core form (was `templates/admin/emulator_profiles.html` + `static/js/od_admin_emulator_profiles.js`, same `/api/emulator-profiles` contract) and the browser-player pilot, RetroAchievements and firmware panels that used to mount as a React island under the Jinja form. The island mount in `main.tsx` is gone with the template body. H-D.5 port 2; the inventory count is 28 pages + 3 partials.
- **Admin › Detail layout is a React page, and the admin Jinja tail is a census.** `DetailLayoutPage` replaces `templates/admin/detail_layout.html` + `static/js/od_admin_detail_layout.js` — same `/api/layouts/detail` contract (ordered `{ id, visible }`, empty list = reset), keyboard-reachable Up / Down buttons with accessible names, a retry on a failed load. `docs/dev/admin-jinja-inventory.md` lists the 29 admin pages (+ 3 partials, 5,032 template lines, 34 handler files) still server-rendered, what each depends on, and the port order — Tier 1 small panels → Tier 2 forms → the Libraries & scans hybrid last.
- **Five more backend modules under 1,000 lines, as pure moves (H-D.4 batch 2).** `software_identify.py` 1,403 → 736 (`software_identify_store` Stage D candidate rows · `software_identify_custom_game` custom kinded games · `tgdb_platform_match` Stage E platform matching); `preset_themes.py` 1,405 → 748 (`preset_themes_catalog` is the preset table, `preset_themes_geometry` the per-system chrome geometry — `GENERATOR_VERSION` unchanged, no theme output changed); `rom_archive.py` 1,227 → 660 (`rom_archive_types` extension tables · `rom_archive_select` member choice · `rom_archive_zip` zip / gzip / bundle — the 7z / rar extractor shims stay); `store_ownership.py` 1,113 → 267, one module per store (`store_ownership_common` · `_gog` · `_epic` · `_amazon`; Steam, CSV import and the summary stay); `routes_apis/game.py` 1,007 → 385 with the five batch routes in `game_batch.py`. Every original module re-exports what callers import; eight test patch targets followed their functions (`_outbound` per store, the batch routes' `user_can_access_game` / `run_in_background`). Ratchets re-homed at identical totals: api-envelope 11, get_json 103, print 591.
- **`routes_apis/scan.py` is 370 lines, not 1,769; `cover_art_studio.py` is 567, not 1,626.** First two of the H-D.4 backend god-module splits, both pure moves: the unmatched-folder surface now lives in `scan_unmatched_rows.py` (row / glance payload builders), `scan_unmatched.py` (list, duplicates, export, fix logs, reclassify / backfill, bad-match feedback) and `scan_unmatched_edit.py` (amend, mark kind, fix — single and batch), each registered on `apis_bp` when `scan` is imported; the cover renderer's tokens, Pillow painters and title typography are `cover_art_tokens.py`, `cover_art_paint.py` and `cover_art_title.py`, with `cover_art_studio` re-exporting every name callers imported. No route, URL, payload or test changed (one test patch target followed its function). The `get_json` ratchet's 103 call sites are re-homed, not reduced.
- **Every SPA test file is TypeScript, and `tsconfig.base.json` is `strict: true`.** 173 `.test.js(x)` files (member 104, admin 50, shared 17, ops-glance 2) plus the JS test harness modules are `.ts(x)` and strict-clean; the per-package `strict` overrides are gone. The types caught real drift on the way: the api-client's `UpdatesInboxItem` said `game_uuid` where the server writes `uuid`; `EditionsResponse.tags` said `string[]` where the server also sends `{ label, kind }` chips; and `testConventions` would have scanned nothing after the rename. `checkJs` stays off on purpose — the classic theme JS that admin tests import is not SPA source. `@types/node` is a new dev dependency for the tests that read repo files.
- **`GameDetailsPage` is 463 lines, not 1,283.** Seven sections (cover column, quick rows, summary, facts, translations, versions, extras) and three hooks (`useGameDetails`, `useVersionActions`, `useFreshnessCheck`) moved into `pages/gameDetails/`, each owning the state only it read; markup unchanged. The extracted props got real types — `DetailsGame`, `VersionRow`, `CatalogHit`, `ExtrasModel` — which is how `playtime` and `rom_ai_translate` turned out to be objects the old `any` had hidden. `any` ratchet 1,265 → 1,259.
- **`ChatPanel` is 497 lines, not 1,097.** The rooms column, thread header, message list and composer are components under `components/chat/`; mute / archive / leave and the attachment uploader are hooks; the module-level helpers moved out with them. Markup unchanged. Typed props (`ChatChannel`, `ChatMessage`, `ReactionItem`…) showed `message.mine` is the list of emojis you reacted with, not a boolean. `any` ratchet −5.
- **`DupeGlance` is 597 lines, not 1,008.** The compare sub-components, status/reason tables and the exported formatters moved to `components/dupeGlance/DupeCompare.tsx` (the old import path still re-exports them). `CompareField` takes `ReactNode` / `unknown` instead of `any`. `any` ratchet −3.
- **No SPA component is over 600 lines any more.** Second batch of the decomposition: `ArtStudioPage` 895 → 567, `ImagesPage` 869 → 426, `LibraryApp` 858 → 590, `TrailersPage` 854 → 425, `GameCard` 826 → 562, `AccountModal` 809 → 147, `LibrariesPanel` 741 → 433, `OpsPage` 707 → 243, `opsWidgets` 699 → 287 (+ `opsFormat.ts`), `NewsPage` 696 → 323, `EmulatorFirmwarePanel` 640 → 432. Every cut is at a component's own boundary with its markup unchanged; helpers and sub-components that were already separate definitions moved to sibling modules with the old paths re-exporting. Where props were typed (`BrowseResult`, `CardGame`, `NewsItem`, `TrailerFilters`…) the `any` count fell: **1,265 → 1,224**. `OpsPage`'s widget map is a plain builder now, so its `useMemo` finally lists exactly what it reads. New ratchet **`scripts/component_size_lint.mjs`** (threshold 600) runs in CI.
- **`<Modal>` and `<DataTable>` are `@oneirodex/ui` primitives.** `Modal` owns what every dialog was hand-rolling — a portal to `body` (so no host page's stacking rule can pin it into the flow), Escape, backdrop-click-closes / panel-click-does-not, `role="dialog" aria-modal`, initial focus, a Tab cycle inside the panel, and focus returning to the opener on close. The admin Open-path, Ops-log and Scan-conflict dialogs and the member Open-path dialog sit on it, keeping their own CSS. `DataTable` (+ `PM_IGNORE`) moved from the admin app into the package so member tables can share it; admin keeps re-export shims.
- **Every SPA button is `<Button>`.** 112 hand-spelled `<button className="od-btn …">` sites across 32 files moved onto the `@oneirodex/ui` primitive, which grew `secondary` / `quiet` variants, `size="lg"` and `pill` — all mapped onto classes already in `od-primitives.css`, no new CSS. `od-btn--accent` (admin-only `ops.css`) stays a `className` pass-through. New ratchet `scripts/od_btn_lint.mjs` runs in CI with an **empty** baseline, so a new raw site fails the build. `.od-cbtn` context-bar buttons are a different family and are untouched.
- `showToast` is one module. The member and admin apps each carried a byte-alike copy of `frontend/shared/src/toast.ts`; both paths are now re-export shims of `@oneirodex/ui`, and the two app test suites merged into one shared suite (ten cases, the union of both). `any` ratchet 1,276 → 1,266.

### Security
Findings of the 2026-09-30 sweep (three reviews: access control; injection, files and network; client, desktop and deployment), each fixed with tests.
- **Private files under `/static/library/` are no longer served to anyone with the link.** Saves, extracted ROMs, chat attachments and the companion's command queues are refused as static files; BIOS needs a signed-in member; chat attachments are served by `GET /api/chat/attachments/<name>`, which checks the channel.
- **Sessions end when an account is disabled or its password changes**, remember cookies included (the session names a password fingerprint). **Every member signs in again once after this update.**
- **Setup wizard steps 2-4 require the admin created in step 1** (they were open to any visitor mid-setup, mail settings included). Setup no longer logs the form (it held the password).
- **API tokens need the `admin` scope for admin and librarian routes**, whoever owns them, including routes that check the role in their body; a token can only mint tokens with scopes it already holds.
- **OIDC links accounts by the provider's subject, or a verified email on first sign-in, never by username**, and never overwrites the local email (`users.oidc_subject`, Alembic `b3f9d2c7e1a5`). An unverified email that matches an existing account is refused rather than linked or duplicated; `OIDC_TRUST_PROVIDER_EMAIL=true` trusts a provider that omits `email_verified`. This also fixes first-time SSO sign-in, which refused every new user with "Account is disabled".
- **Invite-only chat spaces stay private through the channel API**; **live event streams** send each member only what they may see; a blocked member cannot lift the block; an invite link registers one account; usernames are unique regardless of case.
- **The login rate limit ignores `X-Forwarded-For`** (set `TRUSTED_PROXIES` behind a proxy); login checks the password before revealing account state; SMTP, IGDB and OIDC secrets are no longer rendered into admin pages (blank keeps the saved value); provider keys and database errors no longer reach logs or responses.
- **Crafted archives cannot move or delete files outside the ROM cache, and symlinks inside game folders are not followed** (downloads, zips, hashing, covers). Outbound connector calls go through the SSRF-guarded client, CGNAT and cloud-metadata addresses are blocked, and cheat files have size and count limits.
- **Desktop companion:** game IDs are validated before any path is built, destructive commands refuse the installs root itself, network (UNC) paths are refused before any filesystem probe unless their share is listed under **Trusted network shares** in the companion, and a public server over plain `http://` is refused (LAN addresses, including `.lan`, `.home.arpa`, `.internal` and `100.64.0.0/10`, still allowed). Downloads check every redirect hop, and uninstall keeps the install record until the files are gone.
- **Deployment:** Postgres is published on `127.0.0.1` by default (`POSTGRES_HOST_BIND` to opt in to LAN) with narrower `pg_hba` rules; LiveKit runs without `--dev` and needs real keys; SD.Next binds to loopback by default (`SDNEXT_HOST_BIND`); `install-linux.sh` no longer sets the `postgres` superuser's password; images no longer copy runtime library data; templates stop shipping `postgres` as a password.
- **Follow-up checks on files, archives and outbound calls.** An `info.nfo` that is a link is no longer read into the NFO text every member sees (reads are capped at 256 KB), and firmware files that are links are not copied by the admin scan, the boot import or `scripts/import_bios.py`; files are vetted when opened, so a file swapped for a link while a folder download is streaming stops the download. The move import restores from a private copy of `db.dump` that was hashed as it was written. Acquire / Arr errors no longer return the exception text (it held the `?apikey=` of SABnzbd and AllDebrid and the internal address). Redirects keep `user:pw@host` credentials and the default-port `http`→`https` upgrade keeps its headers; a host name the server cannot resolve is refused instead of being dialled unpinned; Azure (`168.63.129.16`), Oracle (`192.0.0.192`) and AWS IPv6 resolver metadata addresses are always blocked. Cheat storage has a total bound (`CHEAT_STORAGE_MAX_BYTES`, 256 MB) and the per-game cap holds under simultaneous uploads.
- **Second adversarial pass over those fixes.** Folder and single-file downloads, the browser-play ROM endpoint, `.cue` bundles and local covers/screenshots are served from the file that was vetted, with the game folder resolved once, so a share writer swapping a file or folder for a link mid-request gets nothing; a download that fails part-way now aborts instead of finishing a corrupt zip with a 200; macOS and Windows installs ask the OS which file a descriptor really is; files dated before 1980 no longer fail a download. The freshness check no longer reads a linked `version.txt` (it could expose any readable file as the game's version) or a game folder that leads out of the library; `scripts/import_bios.py --apply` refuses a file swapped after the scan and never overwrites a firmware file with itself; the move import refuses a swapped-in named pipe instead of hanging; the `oneirodex.json` sidecar is written by rename (never through a link), read with a size cap, and no longer makes a game look updated. Outbound calls refuse URLs that Python and `requests` read differently (a backslash in the userinfo, or `%31` / `%2e` in the host), send the host name to a proxy that applies under `HTTP(S)_PROXY` / `NO_PROXY` instead of a pinned address, and treat cloud-metadata addresses wrapped in NAT64 / 6to4 / Teredo / IPv4-compatible / SIIT IPv6 forms as blocked even with `ALLOW_PRIVATE_LAN_URLS`. Desktop companion: on macOS a queued "open path" reveals an `.app` or other package in Finder instead of launching it; file-operation helpers refuse UNC, device and relative paths before touching the filesystem; the TypeScript and Rust server-URL checks share one fixture list.
- **Legacy admin pages escape file and metadata names**, `data-od-click` runs only listed handlers, free-game claim links must be http(s) (or the store deeplinks the server builds), and the browser-play bridge accepts messages from its own origin only.

**Upgrade notes.** Everyone signs in again once. SSO users whose provider does not send `email_verified` are refused until the provider sends it or `OIDC_TRUST_PROVIDER_EMAIL=true` is set. The app container refuses to start while `POSTGRES_PASSWORD` is still the template's `CHANGE_ME…` placeholder. Tools that reached Postgres on the LAN need `POSTGRES_HOST_BIND`. LiveKit users must set `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET`. A workstation serving AI artwork to the NAS needs `SDNEXT_HOST_BIND`. Behind a reverse proxy, set `TRUSTED_PROXIES` so the login limit sees real client addresses. Desktop companion users whose library roots are network shares (`\\nas\roms`) list each share under **Trusted network shares** once. Connectors whose host name the server cannot resolve now fail with `URL host could not be resolved` instead of connecting unchecked. A `POSTGRES_PASSWORD=postgres` stack keeps working but should rotate it ([docker-compose-deploy.md](docs/runbooks/docker-compose-deploy.md)).

## [1.0.0] — 2026-09-18

First stable release. Everything below shipped on top of `1.0.0-beta` (2026-08-06):
the modernization program, the review of the Cursor run, the emulation track
(audio clocks, EmulatorJS as a second engine, save states, RetroAchievements),
drawn theme rooms, and an installable app.

**Upgrading from `1.0.0-beta`**

1. Pull and rebuild: `docker compose up -d --build`. The entrypoint runs `alembic upgrade head`; this release adds three migrations (scan-job schedule fields, `user_preferences.browser_player_engine`, and the RetroAchievements index + `games.ra_*` columns). All three are idempotent, so a boot that already created the columns from the model is not an error.
2. **Reset Default Themes** — Admin → Themes, or (admin) Preferences → Look & density. `GENERATOR_VERSION` moved 36 → 39 across this release (drawn room art, per-console motif colour, the wrapping segmented strip), and themes are served from the library volume, so without this the rooms stay flat.
3. Optional, operator-owned: `scripts/fetch-emulatorjs.sh` into the `EMULATORJS_HOST_PATH` bind to offer EmulatorJS as a second play engine; `RETROACHIEVEMENTS_USERNAME` + `RETROACHIEVEMENTS_API_KEY` in `.env` to match achievement sets. Both are inert when absent — no badge, no promise.
4. The installable app needs **HTTPS**. Service workers require a secure origin, so on a plain-HTTP LAN address the *Install this library* row stays hidden by design.

Nothing in this release requires a database restore, and no configuration key was removed.

### Added
- **Install Oneirodex as an app.** A web manifest at `/manifest.webmanifest` and a service worker at `/sw.js` (root scope) make the member app installable — its own window, its own icon, opening on your shelf. **Preferences → Install this library** prompts on Chromium and says where the control is everywhere else; it hides itself when already installed, dismissed, or the origin is not secure (service workers need TLS). This is the thin-seat path for Chromebooks and locked-down laptops (TC-2b) and the Quest path per the PWA-first ruling. The worker caches **only** versioned static assets — never HTML, never `/api/**`, never cover art — because a service-worker cache is per-origin and outlives a sign-out on a shared machine; offline lands on `/offline`, which carries no library data, and signing out clears the cache.
- **Themes have rooms now, not gradients.** Every era ships drawn scene art (`art/era/<era>.svg`) painted as its own layer behind the product — window, shelves of cartridges and a CRT in the 80s den; posters, a shelf and a portable set in the 90s bedroom; blinds, a big CRT and a disc spindle in the late-90s den; a wall panel and glass AV rack in the 2000s media centre; a lit cabinet row in the arcade; a monitor, tower and keyboard at the desk. The room keeps its era palette and one sentinel colour follows the theme accent, so fifteen presets stop reading as one room fifteen times. `GENERATOR_VERSION` 37 — **Reset Default Themes after deploying**. Art direction: [theme-art-direction.md](docs/dev/theme-art-direction.md).
- **EmulatorJS as browser play engine B (BP-2).** Operator-installed, never vendored: `scripts/fetch-emulatorjs.sh` drops a release into the `EMULATORJS_HOST_PATH` bind, the app offers it only when `loader.js` is there, and Admin → Emulators gains a default-engine choice (disabled with the reason until installed). Play on a supported system (NES, SNES, GB/GBC, GBA, DS, VB, N64, Mega Drive, Master System, Game Gear, 32X, Atari 2600/5200/7800, Lynx, Jaguar, PC Engine, Neo Geo Pocket, WonderSwan, ColecoVision) opens `/static/vendor/emulatorjs/play.html`, which streams the ROM from `/api/downloadrom` like every other engine; anything else stays on WebRetro. Runbook: [emulatorjs.md](docs/runbooks/emulatorjs.md).
- **RetroAchievements: titles say when a community achievement set exists, and members can see their own progress.** Opt-in with `RETROACHIEVEMENTS_USERNAME` / `RETROACHIEVEMENTS_API_KEY`; Admin → Emulators → RetroAchievements matches each cartridge system by the hash RetroAchievements itself uses (iNES/SNES/Lynx/PCE/7800 headers stripped, N64 normalised to z64 — not `file_md5`), and game details grows an Achievements section. Disc systems are left unmatched rather than matched wrongly, a matched set with no achievements promises nothing, and nothing played in the browser unlocks anything — there is no achievement runtime in the WASM shell, and the copy says so. Runbook: [retroachievements.md](docs/runbooks/retroachievements.md). Alembic `d3e4f5a6b7c8`.
- **Save states you can actually use.** Tiles read **Resume** when a state exists (`resume_state` on `/browse_games`, one query per page); the details page lists your states under *Saved states*, each a Resume; the room asks *resume or start fresh* instead of loading a state behind your back; **← Game Catalog** / **Power** / a hidden tab take a state on the way out (`auto`, keepalive upload); and the play bar's **Saves** panel names saves, loads, deletes and syncs. `GET /api/games/<uuid>/saves` lists newest first and flags `is_state`. Play asset cache key `save-states-1`.
- **Members can choose their browser play engine.** Admin → Emulators → *Let members choose their engine*; with it on and both engines installed, Preferences gains a *Play in browser* section (server default / WebRetro / EmulatorJS). Stored per member, honoured only while the admin allows it and the engine is installed; a system the engine cannot run still opens in WebRetro. Alembic `c7d8e9f0a1b2`.
- Admin shell shows the AGPL source offer again when `source_url` is configured.
- **Five architecture decision records** — [0006](docs/adr/0006-asgi-bridge-a2wsgi.md) the a2wsgi ASGI bridge, [0007](docs/adr/0007-four-frontends-one-shared-package.md) three SPAs over the Jinja admin hybrid, [0008](docs/adr/0008-npm-workspaces-single-lockfile.md) npm workspaces, [0009](docs/adr/0009-api-envelope.md) the `api_ok`/`api_error` envelope, [0010](docs/adr/0010-pydantic-request-validation.md) pydantic `@validate_body` — plus [an index](docs/adr/README.md) that records what supersedes what.
- [ci-gates.md](docs/dev/ci-gates.md) — what each CI job actually gates, and the two still owed. Replaces the tracks-era `ci-wishlist.md`, now removed.
- [test-suite-failures-2026-09-16.md](docs/dev/archive/test-suite-failures-2026-09-16.md) — the full-suite failures named and grouped by cause, replacing an unnamed count that no ticket tracked.
- **Agent-harness files stay untracked, and CI now enforces it.** `CLAUDE.md` / `AGENTS.md` were briefly tracked (2026-09-16) on the theory that a fresh clone needed instructions; the maintainer ruled the next day that anything describing how an agent is run against this repo stays off GitHub, whichever agent or model. The contributor-facing conventions they carried (ratchets, test database, route rules, `.env` warning) moved into [CONTRIBUTING.md](CONTRIBUTING.md); `tests/test_repo_hygiene.py` (in the CI core list) fails if any of `CLAUDE.md`, `AGENTS.md`, `.claude/**`, `.cursor/**` become tracked — the three `.cursor/` environment-bootstrap files are the one documented exemption.
- [architecture.md](docs/dev/architecture.md) and root [CONTRIBUTING.md](CONTRIBUTING.md).
- `docker-compose.artwork-local.yml` — SD.Next + GPU only, for a Windows workstation (not the NAS stack). Runbook: [artwork-gpu-workstation.md](docs/runbooks/artwork-gpu-workstation.md).
- [api-envelope-keeps.md](docs/dev/api-envelope-keeps.md) — why eleven JSON sites stay off `api_ok`.
- **Tile preview shows GOG / Epic marks and a trailer source.** Browse still sends only Steam per cover. `GET /api/games/<uuid>/editions` merges store URLs and the first YouTube `video_urls` entry across copies the member can see. The popup paints those marks the same way details does; YouTube is a link, not a second player. A copy in a library they cannot see does not contribute a link.
- **Page-owning SPA loads use the shared status block.** Remaining admin Remote play / Libraries table / Integrations inventory / Images queue / Stock catalog / **Users save** / **Images `IMAGE_SAVE_PATH`**, member Systems / Cheats / Big Picture / **Chat / Notifications / Activity** / **Library browse / FilterBar / Tokens** / **Acquire / Report / Friends dock** / **space rail / voice / store search / wishlist / collections / add-to-shelf / details update-check / invalid trailer URL**, and **Ops glance** use `PageStatus` instead of a bare “Loading…” paragraph. A failed first Ops poll no longer paints empty host panels. Failed Acquire status no longer looks like the module is off. Trailers **Another one** keeps the current player up and floats `LoadingOverlay` (250ms) so the frame does not collapse. Tokens clipboard-unavailable copy and Set completion’s missing-set empty stay inline on purpose.
- **Blank downloaded covers become titled studio art.** A cover that HTTP-200s as a 1×1, a stub, or a near-solid wash is replaced on download (scan, queue, turbo, retry) so the library tile is not an empty hole. Screenshots are left alone.
- **Admin firmware collection scan.** Admin → Emulators can point at a folder of dumps you already own (subfolders included), install every name the service asks for, pick which dump to use when filenames collide, and copy a markdown list of what is still missing. Same walk as `scripts/import_bios.py`. Oneirodex still never downloads BIOS.
- **Set completion and Playtime use bar two.** Platform/region identity, owned count, **Systems** / **Browse library**, and the region filter live in the context bar; Playtime totals (`duration · n games`) sit in the trail instead of a page title card.
- **Admin Users roster is the editor.** Invites / Support sit in the top bar; **Edit** saves role through the existing user API. The classic second editor is gone.
- **Oneirodex public string (ADR 0003 phase 1).** UI, Help, README, user/admin docs, and the desktop window title say **Oneirodex**. Package path, Docker image, GitHub repo, `GT_*`, and `gt-` CSS stay `oneirodex`. Danger-zone confirm is `RESET ONEIRODEX`; `RESET ONEIRODEX` still works.
- **Play-mode matrix for every platform.** Tests and play-skins cover the full `LibraryPlatform` enum — not only NES and Game Boy. SG-1000 and Neo Geo Pocket Color browser-play via already-shipped WASM. Legal sample fetch adds Game Boy Color (`cgb-acid2`) and SNES (`SuperBossGaiden.sfc`). Remaining browser systems stay documented as skipped until a licensed URL exists.
- **Catalog disagreement goes to Review.** A high-confidence IGDB hit is still checked against Steam / GOG plus unique-exact MobyGames / TheGamesDB. Folder `Doom` / IGDB `Doom 3` writes `catalog_disagreement` instead of auto-importing or peeling the name until it fits. Remaster/subtitle store titles are no-signal, not a veto.
- **Remaining sheets use radius, type, and semantic colour tokens.** Member Chat / News / Big Picture / Calendar / Collections / details / filters / cheats / dock, admin styles / Dupe glance / Ops, plus classic scan jobs, game details, base, account, profile, and setup. Hardware-family marks are `--od-family-*`. Token ratchet **1074 → 0**. Member SPA needs an image rebuild; classic admin needs **Reset Default Themes**.
- **More small sheets use radius and type tokens.** Scan conflict, Open path, Propose leaves, Command palette, Chat slide-out, store links, library selection bar, DataTable, game preview, glass, Loading overlay, Cheats, plus classic admin Help / Dashboard / Server status / shell / Identify. Token ratchet **1195 → 1074**.
- **Classic admin JSON failures use the shared envelope.** `api_error` can put job/queue `status` and honesty `code` on the body (`body_status` / `body_code`) without colliding with HTTP `status=` or envelope `error_code`. Scan-queue rejected/started, library reorder/delete confirm, unmatched delete, and download `path_missing` / request status migrated. Ratchet **41 → 11** annotated keeps (`/healthz`, batch `ok`, Ollama, hardlink preview, game-details play status, OIDC report).
- **Arr refusals use the shared envelope.** A UTF-8 BOM on `routes_arr.py` made the lint skip the file. The ratchet now reads `utf-8-sig`. Arr module/indexer/search/download/hardlink errors go through `api_error`; job-state payloads through `api_ok`. Remainder still **11** keeps.
- **Trailers and Ops failures use the shared envelope.** Empty trailer results stay HTTP 200 with `code` / `message` as data. Trailer 500s and Ops/library-health 503s no longer return `str(exc)`. `/healthz` is still `{status: 'ok'}` for probes. Ratchet **50 → 41**.
- **Thirteen small stylesheets use radius and type tokens.** Help, Trailers, VR, Ownership, mobile density, plus form-components, sidebar, table-components, settings shell, system logs, integrations tabs, whitelist, and IGDB settings. Classic CSS needs **Reset Default Themes**; member SPA pages need an image rebuild.
- **Preferences opens again.** The grouped room-card picker crashed because Jinja treated `group.items` as `dict.items`. It now walks `group['items']`.
- **Nineteen more APIs report failure through the shared envelope.** Playtime, SMTP, IGDB settings, filters, assists, folder browse, layouts, LiveKit tokens, VR browse, ambient lighting, challenge solver, remote play, plus libraries crop preview, whitelist delete, Playnite import, loading icons, metadata search, invite delete, and preferences. Ratchet **130 → 50**. SMTP/IGDB save still include `status: 'success'` for classic admin JS; error bodies use `ok` / `success` / `message` (`api_error` cannot carry a body `status` key). IGDB no longer returns raw exception text.
- **Twelve more APIs report failure through the shared envelope.** Calendar, locale, admin games search, scan/match, notifications, SSE fallbacks, updates store-search, malware-scan refusals, plugins/activity stream, librarian decorator, Flask download/ROM ASGI fallbacks.
- **Decade room themes.** Preferences is no longer a tiny colour-chip grid. Six era rooms (1980s wood den, 1990s teen bedroom, late-90s carpet den, 2000s media centre, arcade floor, computer desk) plus the existing colour cabinets sit in the same wallpaper/window/floor language as browser play, on member *and* admin chrome. Untitled-game placeholders and Art Studio backup packs follow the room. Needs **Reset Default Themes** (`GENERATOR_VERSION` 17) so volume copies pick up `od-era.css`.
- **Amazon Games live ownership register sync.** Same shape as Steam / GOG / Epic: IDs and names into `UserOwnedTitle`, never a download. Unofficial Nile / Heroic entitlements; paste a token JSON (or household env). Fail honestly on 401. CSV still works.
- **Disc chips on game details.** Multi-disc titles show count + Disc N on the details identity row. Tiles stay at the UID-001 badge cap.
- **Oneirodex identifier phase 2 started (dual names).** Compose `APP_IMAGE` / `APP_CONTAINER_NAME` keep existing `oneirodex-*` defaults. Preferred Hub image once published: `cephyrixzyth/oneirodex`. Package / `GT_*` / `gt-` unchanged.
- **GOG and Epic live ownership register sync.** Same shape as Steam: IDs and names into `UserOwnedTitle`, never a download. Unofficial Galaxy / launcher surfaces; paste a refresh token or Epic device-auth JSON (or household env). Fail honestly on 401. CSV still works.
- **Operator notes for snes9x / genesis_plus_gx non-commercial clauses.** Quotes from upstream plus questions to take to a lawyer — [webretro-core-clauses.md](docs/admin/webretro-core-clauses.md). Not counsel.
- **Operator privacy / data-handling notes.** What the host stores, what can leave if you enable SMTP / metadata APIs / OIDC / LiveKit / GitHub support, and how `child` accounts are denied download and Acquire — [privacy-data-handling.md](docs/admin/privacy-data-handling.md). Not a public ToS.
- **Toasts are dismissible on admin too, and new games wait for the scan to finish (UX-B7).** Classic `$.notify` calls the same aurora toast. A running scan no longer announces "N games added" mid-pass.
- **Report takes ideas as well as defects.** "Report issue" collected feature requests into the same
  pile as bugs, so triage had to read every title to sort them and a request filed as a defect read as
  a broken product. The form asks first, the `kind` rides through to the GitHub issue title and labels,
  and the rail entry is now just **Report**
- **Notifications archive themselves.** Reading one changed a dot and nothing else, so the list only
  ever grew. Inbox now holds what is outstanding and everything read moves to **Archive** — available,
  not deleted, and not in the way
- **Choose which sites headlines come from.** The feed list was a hardcoded tuple. `GT_NEWS_FEEDS`
  replaces it for the operator (http/https only — the server fetches this list), and each member can
  switch individual sites off on the News page. Every configured source is listed whether or not it has
  an article today, so a quiet site is still switchable
- **Rail sections fold away.** Twenty-three destinations is a long column and most sessions live in one
  part of it. Each group heading is now the control that collapses its group, remembered across
  sessions. A collapsed rail forces every group open — at icon width the headings are hidden, so a
  folded group would be destinations that vanished with no visible way back
- **Rail icons animate on hover** — a one-shot pop that settles slightly larger, so the row the pointer
  found is distinct in a column of similar marks. Reduced motion keeps the size change and drops the
  travel
- **Scan locations beyond the server's own disk** (`GT_LIBRARY_ROOTS`). The folder browser and the
  path allowlist both keyed off a single `BASE_FOLDER_*`, so a NAS share was unreachable even when
  the host had it mounted. Roots are declared as `Label=/path` pipe-separated, join the allowlist in
  one place (`get_allowed_base_directories`), appear as a **Scan location** picker on Auto Scan and
  Manual, and get their own Ops path-health row — a share that stops being mounted now reads as
  *not mounted* instead of as an empty library. New `GET /api/library_roots`
  ([remote-scan-locations.md](docs/runbooks/remote-scan-locations.md))
- **macOS and Windows installers** — `install-macos.sh` (Homebrew, PostgreSQL 17, launchd notes) and
  `install-windows.ps1` (winget prerequisites, `psql.exe` discovery off `PATH`, mapped-drive warning).
  Native install was Linux-or-manual before. `install-linux.sh` gains `--library-roots`, and all three
  write `GT_LIBRARY_ROOTS`. Service units for all three OSes in
  [install-native.md](docs/runbooks/install-native.md)
- **Account modals** — profile, avatar, password, invites and API tokens were five server-rendered
  pages in three visual idioms; reaching one meant leaving the app and losing your scroll position.
  They open as one modal over the current page now, built as the same object as the game preview
  popup (same scrim, z-index band, panel radius, glass, close affordance) with a segmented switcher
  between the five panels. New `/api/account/*` endpoints back them; the Jinja pages remain as the
  no-JS and Big Picture fallback and every menu entry keeps a real `href`
- **Invites without an email address.** The link *is* the invite — email was only one way to deliver
  it — but the form demanded an address and handed it to a mailer that a household without SMTP had
  never configured, so the link was created and shown to nobody. The address is optional now and the
  response reports `emailed` honestly instead of implying delivery
- **Admin: add a member with no email at all** (Admin → Invites). For a child's console login or the
  living-room account, where an invite has nowhere to go. `users.email` is `NOT NULL UNIQUE` and is
  read unchecked in several places, so these accounts get an unroutable RFC 2606 `.invalid`
  placeholder rather than a relaxed column; it is never displayed as an address
  ([members-and-invites.md](docs/admin/members-and-invites.md))
- **Fonts and firmware install with the server.** Both were scripts nobody ran: the picker offered
  five faces and shipped none, and a populated local BIOS folder still read as empty. Fonts install
  in the background and never block startup (`FETCH_FONTS_ON_BOOT`); firmware imports from
  `BIOS_IMPORT_SOURCE` and never overwrites
- **Editable cover text in the Art Studio** — headline, subtitle and a title-size slider. The
  renderer always accepted these and only the preview forwarded them; Generate now matches what the
  preview showed
- **API envelope ratchet** (`scripts/api_envelope_lint.py`) — the shared response envelope landed
  with two files migrated and the problem then grew from ~699 call sites to 1194. Existing sites are
  recorded; a file may never exceed its count
- **Two-bar chrome** — side rail + top bar (`SideRail`, `TopBar`, and the `partials/rail.html` ·
  `partials/topbar.html` Jinja equivalents) so React and classic pages present one shell. Page views
  moved into bar two across both stacks; admin adopted the same bar one and its pages retired their
  now-duplicated titles
- **Chat pop-out** — `openChatPopoutWindow()` plus a `?popout=1` chrome-less host, matching the pattern
  the Friends dock has used since the social wave. Chat no longer blocks library interaction
- **Bad-match feedback** — operators can say a proposed match is wrong, on both the React `DupeGlance`
  and the classic unmatched table, so the two surfaces do not disagree about whether feedback exists
- **Game preview popup** — hover surfaces the state that actually decides whether a title can be played
- **Local installer builds** — `scripts/build-installers.sh` + [local-installers.md](docs/runbooks/local-installers.md);
  desktop installers no longer require GitHub Actions. Per-host limits are stated rather than implied —
  a `.dmg` genuinely needs a Mac
- **BIOS import** from an operator-supplied local collection (`scripts/import_bios.py`), preferring the
  majority copy when candidates disagree
- **Cabinet playback on the WebRetro play bar.** Save / Load / Rewind (hold) / fast-forward / Picture (CRT · Sharp · Soft) / shortcut help. RetroArch rewind is on for light cores with a 10 MB buffer; it stays off on N64/PS1/Saturn/Dreamcast/PSP. No shader packs, no run-ahead — [browser-play.md](docs/user/browser-play.md)
- **Ownership polling** (`oneirodex/utils/ownership_poller.py`) and a `/styleguide` route
- **CSS token lint** (`scripts/css-token-lint.mjs`) with a baseline — 2365 violations down to 1317
- **Sortable classic tables** (`js/od_sortable_table.js`) — the Jinja counterpart to the React
  `DataTable`, so a table sorts the same way on both stacks instead of per page or not at all. Adopted
  on **Active Scan Jobs**, which had no sorting at all, and on **Unmatched**, which had its own
  private implementation. A page opts in with two attributes and the module wires itself up, because
  a page that must remember to call something eventually will not. A table that should arrive already
  ordered declares it in markup (`data-od-sort-default`) rather than being re-sorted after each render
- **Theme asset freshness check** (`oneirodex/utils/theme_freshness.py`), surfaced as a **Theme assets**
  panel in the Ops console. Theme CSS only reaches `static/library/themes/` on a **Reset Themes**, and
  nothing reported the drift — the only symptom was "the fix didn't work". The panel hashes source
  against deployed and distinguishes *behind* from *never deployed*, since those are different problems
  wearing the same number. It never copies anything; the fix stays an operator decision

### Changed
- **A console's loading motif now carries that console's colour.** Every motif was already drawn in `currentColor` and `--od-platform-accent` was already set per system family, but `.od-loading-motif` read `--od-accent` — so a Mega Drive cabinet spun in the theme accent like everything else. Non-system pages are unchanged (the fallback is the theme accent). `GENERATOR_VERSION` 38 — Reset Themes after deploying.
- Discover shelves: the News / deals / Upcoming rows' scroll bar sits at the same gap under the tiles as every other row (article tiles overlay their caption, so the row no longer reserves a caption strip for them); a **mouse drag anywhere on a row — first tile included — pans it**, with the click after a drag swallowed so a tile does not open; a Steam free-game tile whose 2:3 capsule does not exist falls back to the store's `header.jpg` instead of an empty frame.
- Discover **Upcoming** shows what you do not hold: library titles still ahead of release appear only if *you* favourited or requested them, and the rest of the shelf comes from the IGDB release cache for the systems your libraries hold — titles with no library row, as tiles with a `Coming · <platform>` badge and the date, linking to that platform's licensed catalogue. It used to list library games with a future date, i.e. things the household already had.
- Browser emulator (EMU-AUDIO): the play assets' cache key is bumped to `play-clock-2` — it had sat at `leave-guard-1` through two refresh-clock fixes under `max-age=3600` with no validator, so a browser holding the old file kept it. The refresh sampler now waits for `visibilitychange` when the player boots in a hidden tab (`requestAnimationFrame` does not tick there) and logs that it is waiting instead of logging nothing. The device's audio rate is logged at boot (`Audio device: 48000Hz`) and both clocks are stamped on `<html>` as `data-od-refresh-hz` / `data-od-audio-hz`. `audio_latency` 96 → 128 for underrun headroom on a main-thread core. Ships with the image — no Reset Themes.
- **CI `pytest-core` runs the marker set, not a hand list.** `tests/ -m "not integration"` (3,792 tests, 11m24s on the runner) minus an explicit `--deselect` list of the 31 known failures that reproduce there. A new test file is gated by default; the deselect list is the exception list and only ever shrinks. The hand list of ~113 files had let 42 failing files ship unnoticed.
- `@oneirodex/api-client` exports every resource factory as a value (`createPlaytimeApi`, `createWishlistApi`, `createDiscoverApi`, `createGameApi`, `createUpdatesApi`, …). Until now only `createCollectionsApi` was, which is why collections was the only typed module any SPA had adopted. Member `api/playtime.ts`, `wishlist.ts`, `favorites.ts`, `discoverPins.ts`, `gameEditions.ts` and `updates.ts` now sit on the typed modules; page exports and error shapes are unchanged. Client gaps closed on the way: `listRequests({all})`, librarian `resolveRequest`, `listFavorites({name, itemKind})`, `updates.scan` / `storeSearch` / `addWanted`, and `AbortSignal` on `playtime.me` / `discover.setPins`.
- Deep discounts (`store_deals`) can actually fill: CheapShark now 400s a generic User-Agent, and their Savings sort treats `desc=1` as 0% off first. Fetches send `Oneirodex/1.0 (self-hosted library)` and `desc=0`. A boot poller warms the cache so Discover does not wait on outbound HTTPS; a failed pull keeps the last good snapshot. Init still seeds the shelf. Unraid image rebuild is still the live-tree ship — this environment cannot reach the NAS.
- Browser emulator: a display-refresh sample that finished during boot is no longer dropped. `afterStart()` now calls `tryApplyConfig()`, and the first `retroarch.cfg` write waits briefly for `measureRefreshHz` so `video_refresh_rate` can land before `callMain`. Does not rewrite cores; `audio_max_timing_skew = "0.15"` stays the WASM pin. Human console check on a high-Hz panel still required (EMU-AUDIO).
- Discovery shelves admin delete uses the house confirm dialog instead of `window.confirm` (UID-060). Theme JS cannot import `frontend/shared`, so the dialog is copied in-file (named buttons, danger tone, Cancel focused). `GENERATOR_VERSION` **31** — Reset Themes required so the volume copy of `discovery_sections.js` / `admin_discovery_sections.css` picks it up.
- `@validate_batch_body` lands for partial-success JSON. `POST /api/games/batch/favorite` uses it: missing `favorite` / `uuids` is `422 unprocessable` with `detail` naming the field **and** `updated` / `skipped` / `errors` / `limit` so the member batch bar does not go blank. Over-limit is still 400. Success `ok` is still "did every item succeed".
- Member collections CRUD goes through `@oneirodex/api-client`'s `createCollectionsApi` on the existing browser requester. Page exports (`fetchCollections`, `createCollection`, …) and error shape are unchanged. `searchGames` still hits `/api/search`.
- Playtime start, wishlist create/resolve, API-token create, and related-media create adopt `@validate_body`. Missing required fields (`game_uuid`, `title`, `status`, `name`) are now `422 unprocessable` with `detail` naming the field, not the old `400 bad_request` sentence. Semantic refusals (unknown status / preset / media kind) are unchanged.
- Library-tools JSON routes with a real presence/type guard (`proposals/approve`, `proposals/scan_roots`, doctor dry-run / write / apply-renames, `check_freshness`) adopt `@validate_body`. Missing `library_uuid` / `roots` is now `422 unprocessable`. Dual-input propose/import and the all-optional Steam backfill stay unwrapped.
- Chat mute, space-member add, and quality-profile score adopt `@validate_body`. Missing `muted` / `user_id` / `title` are now `422 unprocessable`. Channel/space 404 still follows a well-formed body.
- PC-cheat create and companion lifecycle POST adopt `@validate_body`. Missing `label` / non-list `records` are now `422 unprocessable`. Unknown cheat method, RetroArch-surface refusal, and missing companion stay in the view.
- Wanted add/fulfill, hardlink preview/apply, game-server create, and admin malware-scan adopt `@validate_body`. Missing `game_uuid` / `source` / `dest` / `display_name` / `connect_string` / `path` are now `422 unprocessable`.
- Acquire download and announcement create adopt `@validate_body`. Missing `url`/`magnet` or `title`/`body` are now `422 unprocessable`. In-view librarian/admin checks still 403 after a well-formed body.
- Check-username and layout-preset create adopt `@validate_body`. Missing `username` or `name`/`layout` are now `422 unprocessable`. Unknown section ids and the 64-character preset name cap still 400 from the view.
- Patch-catalog attach and artwork apply adopt `@validate_body`. Missing `game_uuid`/`source_url` or `url` are now `422 unprocessable`. Unknown image kinds and non-http(s) URLs still 400.
- Stock-avatar pick and password change adopt `@validate_body`. Missing `id` or password fields are now `422 unprocessable`. Unknown avatar ids still 400; a wrong current password is still 401.
- AI apply-triage adopts `@validate_body`. Missing `game_uuid` or `title`/`name` are now `422 unprocessable`. Auto-apply still 403 after a well-formed body.
- Discovery shelf create/update adopt `@validate_body`. Missing or blank `name` is now `422 unprocessable`. The 50-character cap and shelf-config checks stay in the view (still 400).
- Full-game delete and image delete adopt `@validate_body`. Missing `game_uuid` / `image_id` is now `422 unprocessable`. Unknown ids still 404; a running scan still 403 for a well-formed body.
- Library crop-preview adopts `@validate_body`. Missing `image_data` is now `422 unprocessable`. Decode / PIL failures stay 500.
- Admin cover-apply and artwork-generate adopt `@validate_body`. Missing `game_uuid` / `url` is now `422 unprocessable`. A well-formed generate body is still 403 when generated artwork is off.
- Arr download and hardlink-preview adopt `@validate_body`. Missing `download_url` / `library_dest_dir` is now `422 unprocessable`. A well-formed preview body is still 403 when the hardlink pipeline is off.
- Art-studio preview/generate/apply adopt `@validate_body`. Missing `title` / `pack_id` is now `422 unprocessable`. Mode-dependent apply checks and disk errors stay in the view. The file's `request.get_json` count does not drop: `_json_body()` remains for stock generate, batch, and system-marks.
- Discovery order/visibility, cover search (`query` or `game_uuid`), and quality-profile set-active adopt `@validate_body`. Missing `sections` / `section_id` / `is_visible` / query-or-uuid / `id` aliases are now `422 unprocessable`. Negative display order still 400; unknown shelf/profile ids still 404.
- **Probe endpoints renamed — `/healthz` → `/pulse`, `/readyz` → `/awake`.** **Breaking.** The trailing `z` is a Kubernetes convention and Oneirodex ships on Docker/Unraid, so the paths now say what they do. Response bodies, status codes and the `probe` field are unchanged, so a healthcheck only needs its URL updated. Compose is updated; **an existing Unraid container template pointing at `/healthz` or `/readyz` must be repointed or its healthcheck will fail.** Captured samples renamed to `docs/media/screenshots/pulse.json` / `awake.json`.
- **Legacy `GameTheca` identifiers removed — clean break, no back-compat ([ADR 0003](docs/adr/0003-product-name-oneirodex.md) finished).** **Breaking.**
  - Env: `ONEIRODEX_*` is the only prefix. The `GT_*` fallback is deleted from `product_env.py`, so **an `.env` still using `GT_*` silently falls back to defaults** — update it before redeploying. `LEGACY_PREFIX` / `NEW_PREFIX` are gone; `product_env.PREFIX` replaces them.
  - localStorage: `gt.*` keys are now `od.*` (`gt.library.layout` → `od.library.layout`, and 8 more). **Saved layout, filter, rail and palette state resets once** — no migration shim by design.
  - Danger zone: `RESET GAMETHECA` is no longer accepted. The phrase is `RESET ONEIRODEX`.
  - Admin Ops dashboard widget ids follow the probe rename, so **a saved Ops layout resets once**.
  - `product.LEGACY_NAME` is deliberately kept: it is read (never written) to recognise stock themes authored by older versions, not branding.
  - Historical `CHANGELOG.md` entries and `docs/adr/**` keep the old string on purpose — do not rewrite them, and do not rewrite git history.
- Member SPA remaining `src/api/` wrappers sit on `createBrowserRequester` (same shape as admin `adminApi.ts`). FormData / fire-and-forget writes use `send` / `sendResult`. Chat / voice / space-rail / PC cheats / related media / loading-icon / library-scan toast poll use those verbs too. Preferences HTML and EventSource stay off this path.
- `POST /api/support/tickets` adopts `@validate_body(CreateSupportTicketBody)`. Missing title is 422 `unprocessable` instead of 400.
- **Copy pass (member + admin).** One voice rule: playful where nothing is wrong (empty states, first run), plain where something failed (errors, destructive confirms). Catalog empty/error strings rewritten in `i18n.js` **en and es together**; member-facing `api_error` detail rewritten; the scan-lock message is one sentence across **6** sites and no longer says “try again later” (retrying does nothing — waiting for the scan does); image-size refusal names the real **60 megapixel** bound; 11 destructive confirmations front-load the consequence. `Clear` → `Clear filters`; sort labels and `All …` options in sentence case; `Filesize` → `File size`.
- Catalog edge-column tiles keep covers/badges on hover enlarge (bleed ×1.5 for 1fr stretch + `overflow-clip-margin-inline`). `GENERATOR_VERSION` **28**.
- Catalog **Grid** is genre shelves at full tile size without clipping headings (no shell hover-pad pullback). **Rows** height follows the tile-size slider (56–144px). `GENERATOR_VERSION` **27**.
- Libraries panel: view tabs have no underlines; page sits left under the thin bar; column filters sit beside titles (themed typeahead, not white); “N libraries” + Games popover live on the page (not the top bar); Scan/Edit share colour and size; “0 selected” is hidden; optional Group column + action; game counts heat against the platform’s released set. `GENERATOR_VERSION` **26**.
- Admin Dashboard: Reset layout has no rest outline; Health strip grows with Degraded issues; drag/resize use real row pitch (`3.5rem` was parsed as 3.5px and vanished widgets). Layout storage **v4**. `GENERATOR_VERSION` **25**.
- Admins can **Reset Default Themes** from Preferences → Look & density (same `POST /admin/themes/reset` as Admin → Themes).
- Compose binds WebRetro cores from `WEBRETRO_CORES_HOST_PATH` (default `/mnt/cache/appdata/oneirodex/webretro-cores`) so fetched cores survive recreate.
- Catalog / News / Favorites layout control shows the **active view name** (Tile · Rows · Grid, or News Card · Grid · RSS) instead of a fixed “View” label; the unfurl menu keeps the View name for assistive tech.
- Thin member top bar stays solid on tile hover; enlarged Catalog / Discover tiles overlap it (`GENERATOR_VERSION` **24**). No more opacity in/out.
- Catalog / Discover tiles: no outline at rest; hovered enlarge uses a tight accent ring. Library edge tiles overlap left/right (centred scale). Play on a tile follows `--od-tile-*`. `GENERATOR_VERSION` **22**.
- Admin Settings hub is one sheet with On/Off pills beside each title (UID-033 — human QA still open).
- Libraries & scans stays clickable during a live scan: job progress patches in place, unmatched does not rebuild on other panes. `GENERATOR_VERSION` **21**.
- Discover shelves use a pixel hbar, matching News scrollbar spacing, overlay-open tiles, and a Ways to Play rail glyph (UID-020 — human QA still open).
- BBC Micro and Game & Watch are companion leaves (no WebRetro WASM). Their dump suffixes (`.ssd` `.mgw` …) seed AllowedFileType on boot. Authentik groups `oneirodex-admin` / `librarian` / `child` map like the `oneirodex-*` aliases.
- Compose passes remaining OIDC and product-flag env into the app container (no `env_file` dump). Unraid Authentik LAN HTTP: [oidc-authentik-unraid.md](docs/runbooks/oidc-authentik-unraid.md) Appendix A.
- GitHub default is **`cephyrixzyth/oneirodex`**. `SUPPORT_GITHUB_REPO` and `GT_SOURCE_URL` / `ONEIRODEX_SOURCE_URL` follow. Origin URL is `https://github.com/cephyrixzyth/oneirodex.git`.
- Identifier **phase 3a** (landed, then superseded by the clean break above): dual `ONEIRODEX_*` / `GT_*` and `--od-*` aliases. Package path `oneirodex/`.
- Identifier **phase 3b** (2026-08-31): Python package `oneirodex/`; CSS `.od-*` / `--od-*`; live Unraid `oneirodex-*` containers; Postgres database `oneirodex`. Confirm phrase `RESET ONEIRODEX`. `createGamethecaClient` alias and `RESET GAMETHECA` retired with the clean break.
- Icon packs: **library / discover / systems** ship distinct SVGs on Filled, Duotone, Pixel, Soft, and Mono. Outline stays the inline stroke set.
- **Theme packs are system visual languages (`GENERATOR_VERSION` 16).** Each preset now overrides radius, spacing, type and shadow — not just hue. **Reset Default Themes** after deploy.
- **Art Studio idle title size is 1.3×** (floor 0.85×). The slider always posts `title_scale`.
- **Brand glyph is a closed cabinet** (lintel + shelf), so it does not read as a controller.
- **CSP enforces by default.** `onclick=` is gone from Jinja; WebRetro is outside Flask CSP.
- **Library tools live on Libraries & scans.** `/scan_management?active_tab=tools`; `/admin/library_tools` redirects. Auto Scan and the library maker are one page.
- **`/admin/server_status_page` redirects to Ops.** Login and admin still required.
- **Statistics charts sit in a bounded grid** (W27-D3). Chart.js no longer grows a dual-axis scroll.
- **Unmatched dupe compare has Pop out** (W27-C4) on the live Jinja table.
- **Rail glyphs at rest use the theme accent** (W27-E4 code half). Per-theme drawings remain art.
- **Dead sidebar chrome is gone** from `gt_shell_rail.js` (submenu / filter-visibility leftovers).
- **Game details later sections sit beside the facts rail (UX-B4).** Versions, extras, screenshots and trailers used to start below the taller Details column, leaving a hole under a short summary. They now share the two-column grid so that body climbs the left while Details stays on the right. Narrow viewports still read summary → details → the rest.
- **Discover learns what you reach for, without anything leaving the box.** A taste profile is built
  from signals the install already keeps — what you favourited, played, finished, own and downloaded
  — weighted by how much intent each one carries and decayed so it follows you rather than
  fossilising. It drives a **Because You Played** row per title you have really put hours into
  (anchored on playtime, not recency: a row built on something you bounced off reads as a
  misunderstanding), and *Curated for you* now reads the profile instead of the genre-affinity draft
  it shipped with. No model file, no new dependency, no telemetry
- **Collaborative filtering is written, and stays off until it would mean something.** "People who
  played this also played that" needs a population; on a self-hosted box with a handful of members,
  two titles co-occurring once is indistinguishable from coincidence. It switches on at 25 members
  with real play history and is otherwise skipped, with the content-based engine carrying the feed —
  which is the one that actually works at this scale
- **The feed stops showing you the same tiles every morning.** Titles you are shown and never open
  are quietly scored down — to a floor, never suppressed — and opening one clears that immediately.
  The running order is seeded from you and the date, so it is stable all day and different tomorrow
  rather than reshuffling under your pointer between glances
- **Pin the Discover rows you actually use.** Each row header carries a **Pin** button; up to three
  rows stay at the top of your feed. Pins are stored as rows, not positions, so an admin reordering
  shelves does not move your pins off what you chose — and a row that later stops existing is dropped
  quietly rather than erroring, because a genre row going away is not a fault. The fourth pin is
  refused outright instead of silently discarded: a pin that vanished without a word would look like
  a bug
- **Admins can force a shelf to the top of everyone's feed** — `pin_rank` on a discovery section,
  cleared by setting it back to null. Capped at three shelves on purpose, so that a member's own
  three pins can never be pushed below the fold on their own home page. Forcing composes with
  scheduling: a forced shelf outside its event window is still hidden
- **Discover stops showing you the same game five times.** Rows are now assembled as a page rather
  than built one at a time: each row drops titles a row above it already showed and backfills from
  its own depth, and the feed holds at most twenty rows. *Continue Playing* is exempt on purpose —
  what you are playing belongs there regardless. A row thinned below the point where it is worth
  showing is dropped and its slot goes to a row that missed the cut; a row that was **always** that
  short is kept, because a curated three-game zone is not a starved row. Your shelf order is
  untouched: what this decides is which rows fit, never what sequence they run in
- **Deduped rows stay deduped when you scroll them.** The feed hands the browser a token naming what
  each row claimed, and paging a row passes it back. Without it the duplicates would return the
  moment anyone scrolled — the dedupe would have been decoration. An install with no cache still
  gets its feed; it just loses dedupe past the first window
- **Discover knows what you were doing.** Four rows join the feed ahead of the charts: **Continue
  Playing**, **Friends Are Playing**, **Recently Updated Files** (actual update files landing, as
  distinct from the metadata timestamp the *Last Updated* shelf reads), and **News** — announcements
  and live free-game offers in the same vertical rhythm as the game rows rather than exiled to their
  own tab. Every row now says *why* it is there under its title; an unexplained recommendation reads
  as an ad and a named one reads as a feature
- **You decide whether friends see what you are playing.** *Friends Are Playing* is gated on a new
  preference under Notifications → Preferences. On by default, because the common install is a
  household — but limited to accepted friends and never server-wide, and one switch turns it off. A
  pending friend request is not a friendship, and a member who has never touched their preferences
  counts as sharing: absence is not an opt-out, only an explicit "off" is
- **Discover rows go deep, and end in a way out.** Every shelf showed the same eight tiles with no
  way to see the rest of what it stood for. Shelves are now horizontal rows that fill themselves in
  as you scroll them — twelve tiles arrive with the page, the rest follow — up to forty. Forty is a
  ceiling rather than a quota: a shelf shows what it honestly has, and the **See all** tile appears
  only when there is genuinely more than the shelf will display. That tile lands on a real filtered
  Library view when the shelf can be said as a filter (a genre or platform zone), and on a page for
  that shelf alone otherwise
- **Every shelf is now a registered row rather than a branch in one long chain.** Nothing visible
  changes today; it is what lets a shelf be capped, reordered, pinned or deduped against its
  neighbours without each shelf's own code taking part. A row resolves through its section, so a
  hidden or out-of-schedule shelf stays unreachable by direct URL — the new row endpoint is not a way
  around the visibility toggle
- **Discover builds the whole page in one batch instead of one tile at a time.** Every card ran its
  own cover-image lookup, lazy-loaded three relationships, stat'd the game folder twice and re-asked
  whether a companion client was connected — the last of which is the same answer for every card on
  the page. Selection and hydration are now separate passes, so the cost tracks the number of shelves
  rather than the number of tiles: at 120 tiles the feed went from 426 queries to 15, and a title
  appearing on several shelves is fetched once. Nothing about the page changes except how fast it
  arrives. One payload correction rides along — Discover cards reported `updates_count: 0` for every
  game, so the preview popup claimed no updates on titles that had them; it now carries the real count
  the Library and Updates pages already showed
- **Ops console and dashboard tables now sort.** Five hand-rolled panel tables moved onto the shared
  `DataTable`, which gained a `toolbar={false}` mode — these panels hold three or four rows, and a
  filter box above them was the reason hand-rolling them looked reasonable. They already shared the
  styling, so they had the look of the other admin tables and none of the behaviour. Two stay
  hand-rolled on purpose: the key/value detail panels, and the Services checklist, whose row order is
  the order you read it in
- **Child access to the household voice lobby is now a household setting**, not a hardcoded stance
- Chrome buttons and primitive buttons now agree on focus: one ring, one offset, and a fallback so a
  theme missing the token loses the colour rather than the outline
- **Four more surfaces answer through the shared response envelope** — wishlist, support tickets,
  wanted list and the patch catalog, taking the ratchet baseline from **875 to 849**. The wire contract
  is unchanged (`api_ok` / `api_error` still mirror `error`, `message` and `success`, and every HTTP
  status is the same), but the messages stop being developer strings: "Forbidden" becomes "That request
  belongs to someone else", "Not found" becomes "Ticket not found". These are member-facing failures, so
  they are exactly the ones the SPA's shared error component has to render
- **Theme selection lives in Preferences only.** The admin Themes page carried its own swatch grid
  writing the same `current_user.preferences.theme` that Preferences writes, so two surfaces could
  disagree about what was selected with nothing to say which had won. Preferences is the keeper — it
  builds its list from `get_installed_themes()`, so it already covers uploaded packs as well as presets,
  and font, icon pack and tile size live there too. The Themes page keeps upload, reset and delete, and
  now links to Preferences rather than silently dropping the affordance
- **The News page leads with admin notes**, full width, and only when there are any. Headlines dropped
  their full-row span so News and Free sit side by side beneath the notes instead of Free sharing a row
  with an often-empty panel
- **Help quick-navigation is one segmented strip** on the shared `.od-seg` the context bar and admin tab
  strips already use, instead of a third set of individually bordered pills wrapping into ragged rows.
  Help sections became panels matching the admin guide they were meant to resemble
- **Licensed under AGPL-3.0**

### Fixed
- Admin segmented strips wrap instead of pushing the page sideways on a phone. A six-item strip on Admin → Integrations was 457px wide inside a 315px parent; `.od-seg` was `inline-flex` with no `flex-wrap`. Wide layouts are unchanged — at 1280px it is still a single row. `GENERATOR_VERSION` 39, so Reset Themes after deploying.
- Rail glyphs are one shared module instead of two hand-maintained copies that had already drifted: the member set carried a `ways-to-play` glyph the admin set never got. The stated reason for the duplication (staging `frontend/shared` broke the image build) has not been true since the Dockerfile started staging all of `frontend/`; both apps keep re-export shims at their old paths. `any` ratchet 1,277 → 1,276.
- Big Picture no longer offers a thin seat buttons it cannot complete. The Download link, the Install button, the `D` shortcut and the gamepad's west button all ran with no seat check, while `GameActionBar` has refused them since TC-3 shipped — so on a TV, with a gamepad, the failure arrived as far from the press as it possibly could. All four are guarded now, and the two on-screen buttons are absent rather than present-and-failing.
- Tile-size slider in the top bar persists again. It posts `tile_size` alone, and WTForms rejected every SelectField that was absent, so each save came back 400 (swallowed client-side) and the size reverted on reload. `/settings_panel` now treats a post without `_full_form` as a partial save and fills the stored values in underneath.
- Unmatched list carries the name-transform trail again. PR #112 made `transforms` opt-in for CPU reasons, but the only consumer — the "Name transform trail" expander on Admin → Unmatched — never opted in, so it rendered for nothing. The list is paginated now, so the trail is on by default; `include=none` skips it.
- Scan-job cron: the field is labelled **UTC** (it always was evaluated in UTC — `0 3 * * *` from America/Chicago was a 9–10pm local scan); day-of-month and day-of-week follow crontab and fire on *either* when both are set (`0 3 1 * 1` was firing ~once a year instead of ~5×/month); an impossible expression (Feb 30) is rejected instantly instead of after a ~1.15M-step search inside the form POST; an unknown schedule option is refused instead of silently armed as a one-shot.
- `pydantic-core==2.46.5` is pinned explicitly. The shared interpreter has twice been pulled to 2.49.0 by another package, after which `pydantic` refuses to import and every route test hangs; `pip install -r requirements.txt` now reasserts the version `pydantic==2.13.5` requires.
- Docker `frontend-build` stages `tsconfig.base.json` so SPA `tsc --noEmit` keeps jsx/lib/moduleResolution (Unraid `compose up --build` was failing after the TypeScript on-ramp).
- Unraid ship/rebuild scripts pipe `scripts/ops/unraid_reset_themes.py` (the old `scripts/_unraid_reset_themes.py` path is gone).
- Dependabot npm groups are minor/patch only — vite/vitest/typescript majors stay manual (closed the open major grouper PRs).
- **Error flashes no longer time out.** Converting flashes to toasts applied a 6s dismissal to every
  tone, and `base.html` serves login and registration — so "Invalid credentials" vanished before a
  slow reader saw it. Successes and notices still expire; errors wait to be dismissed
- **The chat shell no longer breaks on phones.** The `data-surface="chat"` rule was more specific than
  the ≤900px override *and* later in the file, so it applied a two-column area map against the mobile
  single-column template and squeezed the conversation into an implicit zero-width column. Now scoped
  per breakpoint
- **The Notifications inbox cannot disagree with its own count.** Inbox filtered one page of rows
  client-side, so a member with more read notifications than the page size saw "All caught up" beside a
  "1 unread" badge, with the notification unreachable. Inbox is a server query now
- **Two scan locations sharing a label both appear in Ops path health.** Rows were keyed by label alone,
  so `Archive=/mnt/a|Archive=/mnt/b` reported only the second — from the view whose whole job is to
  reveal a root that stopped being mounted
- **The scan-location picker no longer wipes a typed folder path.** Its initial sync cleared the path
  input, so a re-rendered form after a failed submit lost what the operator had entered. Switching root
  still clears it, because a relative path does not survive changing what it is relative to
- **Flashes on the member shell are toasts, not a bar across the top.** `base.html` has always loaded
  the script that re-homes them; the member SPA extends `base_empty.html`, which did not — so on the one
  page where it mattered most, a flash rendered above the SPA and pushed the whole grid down, then
  pulled it back up when dismissed. Refreshing images on one tile moved the entire library twice. The
  conversion now covers every flash on a shell page, not just the image-refresh one
- **Trailers play inside a set.** The player was a bare iframe on a flat panel — the least evocative
  presentation available on the one page that is purely about watching something. It now sits in an
  analog cabinet drawn entirely from theme tokens (no image), so it recolours with the chosen preset
  instead of pinning the page to one palette
- **Help reads as documentation.** Sections adopt the admin panel treatment, the topic strip moved into
  bar two under short labels — reaching a page's own navigation should not mean scrolling that page —
  and the duplicate "Report an issue" link is gone; the rail already lists Report
- **Ownership is one store at a time.** The page stacked a full connect/import panel for every store, so
  the owned-titles summary sat above three long forms nobody was using. Stores are views in bar two; the
  summary stays put and the chosen store's card opens beneath it
- **The chat pop-out is a chat client at any size.** It was a bare `<main>` filling the window: fine at
  420px, but maximised it was simply the normal page with no navigation. It now has its own titled bar
  and a capped column. `/chat` inside the shell also drops bar two, which had nothing to hold there
- **The Updates refresh control says what it refreshes.** It was the word "Refresh" in bar two, a long
  way from the list it acted on. Now a symbol on the freshness inbox's own rule, with a hover/focus
  tooltip carrying the explanation
- **News sections are bounded.** Free games and headlines each rendered their whole feed into the page,
  so News grew to whatever arrived that day. Each scrolls within itself on desktop
- **Per page reads as a value, not a label** — the select precedes its caption
- **Every rail icon was being cropped.** `RailIcon` spread a `base` that carries width and height but
  no `viewBox`, and without one an SVG maps user units 1:1 to pixels — so an 18px element showed the
  top-left 18x24 of a 24x24 drawing. Whatever sat right of x=18 was simply gone, which is why the rail
  read as a column of similar half-glyphs and why the collapsed rail looked like it was slicing them.
  The admin copy of the same module had kept its `viewBox`; the member copy had lost it. Both now use a
  1-unit padded box so an edge stroke is not halved either
- **Rail glyphs redrawn.** Three pairs were byte-identical — `chat`/`news` (both in the Social group),
  `friends`/`users`, `admin`/`settings` — so the rail genuinely repeated the same mark. Every glyph now
  has a distinct silhouette and one filled signature element, verified as 31 unique drawings
- **Rail brand, icons and labels now share one column.** The brand had its own inset and a 1.4rem mark
  against the rows' 1.15rem icons, so the mark, the wordmark and the nav labels sat on three different
  left edges in the first 3rem of the rail. All three now derive from `--od-rail-inset` and
  `--od-rail-icon-w`
- **A page's controls followed you to every other page.** The first `ContextBar` mounted after login
  never had its portal torn down, so Activity's "Everyone / Friends only" strip sat in the top bar's
  centre slot for the rest of the session — Library rendered it *above* its own view strip, which read
  as buttons that had been added everywhere. React only removes portal children if the unmount runs,
  and a lazy route that suspends and is discarded can skip it. Each `ContextBar` now appends a host
  element it owns and sweeps out any other instance's on arrival, so a missed cleanup self-corrects on
  the next navigation instead of persisting. Reproduced in a browser, then pinned with tests
- **A rebuild was invisible to every lazily-loaded route.** `member-app.js` is deliberately unhashed so
  Jinja can link it, and the `?v=` on that link made the *script tag* fetch fresh — but the lazy route
  chunks `import` the entry by its bare path with no query, and that URL was served
  `public, max-age=3600`. After a rebuild the browser kept running the previous build's shared code in
  every lazy route while the versioned script tag reported the new one (two fetches of `member-app.js`
  at two different sizes, visible in `performance`). Unhashed SPA entry bundles now revalidate like
  theme assets; `chunks/` keeps the long cache, because those names carry a content hash
- **Tiles stayed enlarged after a click.** `:focus-within` matches focus from any source, so clicking
  a tile left it scaled until something else took focus — "you have to click off the screen to make it
  go back down". Every tile-scale rule now keys off `:has(:focus-visible)`, which a mouse click does
  not match and a Tab does, so the keyboard affordance survives
- **The tile-size slider shoved the centred controls sideways.** It expands 0 → 5.5rem on hover inside
  a single flex row, so merely crossing it on the way somewhere else moved the view switcher out from
  under the pointer. The control reserves its expanded width up front. Its hover border is gone with
  it; keyboard focus keeps a ring on the range itself
- **Filters no longer drifts away from the hamburger.** The page name rendered between the rail toggle
  and the Filters slot, so Filters sat at a different x on every page. The two are one cluster now,
  and all bar buttons land on `--od-control-h` — an icon-only button was previously shorter and
  narrower than the labelled one beside it
- **Hover glow raised 25%** (53%/26px/4px → 66%/33px/5px). The ring came off in the previous pass,
  leaving the glow as the only hover marker, and it lost that argument against a bright cover
- **Preview popup buttons no longer sit on top of each other** — the store links row and the
  Open details row both had zero margin
- **Frame removed from the library pager** — a glass panel with a border around a select, a segmented
  control and a sentence, each of which already carries its own shape
- **A long wishlist title made a new row on every resubmit.** `POST /api/requests` looked for an
  existing pending row using the full title but stored `title[:255]`, so anything past the column width
  could never match itself and the duplicate guard silently did nothing. Truncation now happens once,
  before the lookup, so the query and the insert compare the same string
- **Reopening a wishlist request left it stamped as resolved.** `pending` is a valid target for
  `PATCH /api/requests/<id>`, but the handler set `resolved_at` and `resolved_by_user_id` for every
  status, so a reopened row read as pending *and* closed and anything counting by `resolved_at` counted
  it as done. Reopening now clears both stamps
- **Reset Default Themes still told operators to hard-refresh** — the one instruction the cache fix
  above made obsolete, on the very page that runs the reset, contradicting both the runbook and member
  Help. It now says to reload
- **The same wishlist refusal read two different ways.** A child account blocked from requesting games
  got the GT-B1 envelope from a game page and a hand-rolled `{ok: false, …}` with no `error_code` from
  Library multi-select, because `POST /api/games/batch/wishlist` was never migrated alongside
  `POST /api/requests`. Both `can_request_games` denials answer through `api_error` now
- **The patch catalog's disabled-module 403 skipped the envelope**, so one endpoint reported failure in
  two shapes depending on which guard tripped; the same 403 was also copy-pasted into both routes and
  had already drifted. It is one helper now, and `POST /api/patch-catalog/attach` returns its success
  through `api_ok` rather than passing a helper's hand-rolled `ok` straight to `jsonify`. Baseline
  **849 → 846**
- **The envelope ratchet was counting an optimistic number**, which matters more than any single route
  because every migration wave steers by it. It only inspected `jsonify({...})` **dict literals**, so an
  envelope assembled anywhere else was invisible — which is how `patch_catalog.py` was recorded as
  migrated (6 → 2) with its main success path still hand-rolling `ok`, and how `wishlist.py` left the
  baseline altogether with three such returns in it. It now also resolves `body = {…}` → `jsonify(body)`
  and `jsonify(helper())` for bare functions defined in the file or imported absolutely from inside
  `oneirodex/`. Attribute calls like `obj.to_dict()` are deliberately left alone: they cannot be tied to
  one definition, and their `status` is usually a real field rather than an envelope — a lint that cries
  wolf gets `--update`-ed away, which is the one outcome that breaks a ratchet. **The recorded count
  went 846 → 856, and the rise is the point**: those ten call sites were always there, and four of them
  sit in files that had looked clean. `--list` prints every site with the reason it counted
- **Four surfaces the blind spot had been hiding now answer through the envelope** — image delete and
  unmatched-folder toggle in `routes.py`, orphan version cleanup, and free-game claim assist — together
  with the sibling failure branches in the same handlers, so no handler answers in two shapes. Baseline
  **856 → 847**. Six of the ten stay recorded on purpose, because the legacy key there is *data, not an
  envelope*, and "migrating" them would corrupt a response: `preview_hardlink()` returns
  `ok: would_succeed`, so `api_ok` would overwrite a real "no, this would not work" with `True`;
  `ollama_status()` reports `error` as the reason Ollama is unreachable on an otherwise fine 200, and
  `api_ok` strips that key outright; `/healthz` returning `{status: 'ok'}` is the liveness contract three
  runbooks `curl -f` against. **The ratchet's job is to stop growth, not to dictate migration** — a
  tolerated entry is sometimes the permanent right answer
- **The SPA was showing members developer strings instead of the sentences the backend sends.** Every
  one of the 25 `api/` wrappers hand-rolled its own failure path, and they had drifted into two broken
  tiers. The worse one never read the body at all — `throw new Error(\`announcements ${status}\`)` — and
  since `PageStatus` renders an Error's message as the headline, a household member hitting a 403 was
  shown **"announcements 500"** rather than "Free games are switched off". The milder one read `error`
  but dropped `error_code` and `status`, which is exactly what the detail line renders. Both are
  invisible in review because each file reads fine alone; only the set is wrong. One
  `errorFromResponse()` now serves all of them, 28 call sites across 22 modules, and
  `envelopeContract.test.js` asserts the set rather than naming files — a new wrapper is free to appear,
  it just has to use the helper. Two failure paths are exempt with reasons: `/settings_panel` renders
  HTML, and `discover.js` guards a content-type after an *ok* response. The first version of the guard
  only looked for a `new Error()` directly after `if (!response.ok)`, which missed the same flattening
  one level down inside a helper — `tokens.js` had a tidy-looking `readError()` doing exactly it, and
  five more sat in `batchActions.js`. What identifies the bug is reaching for `data.error` to build an
  Error, wherever that happens, so that is what the guard matches now: **ten further sites across six
  modules**. Wrappers that need the parsed body on the success path use `errorFromBody()`, because a
  Response body can only be read once and calling the response-reading variant after that would quietly
  yield the developer string again
- **Six api wrappers could send an empty CSRF token, and the 403 said nothing about why.** Fifteen
  modules each carried their own token lookup, in **nine variants** that differed in exactly the place
  that matters — how many sources they try. Nine walked `meta → input → #csrf_token`, three stopped at
  the input, and two read only the meta tag, so on any page rendering the field rather than the meta tag
  those two sent `''` and the request failed with nothing to diagnose. One `csrf.js` now holds the
  **superset** chain, so consolidating widened every narrow copy and narrowed none, and six modules that
  had been bypassing `window.CSRFUtils` (its own fallbacks, plus a script-element source and a cache)
  now go through it like the rest. The contract test rejects a local redefinition or a hand-built
  `X-CSRFToken` header — it caught two stragglers on its first run
- **Collections answers entirely through the envelope** — the first whole file taken to zero rather than
  a route at a time, **26 → 0**, baseline **847 → 821**. Five of its handlers opened with the same six
  lines (look the collection up, 404 if absent, 403 if the caller may not edit it), so those became one
  `_editable_collection()` and the refusal wording can no longer drift between them. The messages stop
  being developer strings — "Not found" becomes "Collection not found", "Forbidden" becomes "That
  collection belongs to someone else" on a write and "That collection is private" on a read, which are
  different refusals and used to read identically. The two sentences `test_collections_api_wiring.py`
  greps for are kept verbatim
- **Storage, API tokens and attract mode answer through the envelope** — baseline **175 → 151**.
  Two more `str(e)` values stop reaching the browser — both were already being logged, so nothing is
  lost by not also shipping them. `storage.py` keeps one site, now annotated: `preview_hardlink()`
  returns `ok: would_succeed`, the answer to *"would this hardlink work"* rather than *"did the request
  work"*, and `api_ok` stamps `ok=True` — which would turn every "no" into a "yes"
- **HLTB, game mods, game servers and the SMTP test answer through the envelope** — baseline
  **209 → 175**. `hltb.py` no longer imports `jsonify` at all. One more raw `str(e)` — a database
  exception, which can carry connection and schema detail — stops reaching the browser on SMTP save.
  **The SMTP *connection test* deliberately keeps answering 200 with `success: false`**: the request
  itself succeeded and only the thing it tested failed, `admin_manage_smtp_settings.js` branches on
  `data.success`, and the test says so in a comment. The SMTP *settings* save keeps its `status` for
  the same script
- **IGDB, quality stats, reference sets and related media answer through the envelope** — 12 each → 0,
  baseline **257 → 209**. Two IGDB endpoints were **answering HTTP 200 with an error body**, so a
  client branching on status saw a missing parameter or an upstream failure as success. They answer
  400 and 502 now; the only consumer (`admin_game_identify.js`) never checked status, so nothing
  relied on the old codes — but two tests pinned them, and both are updated with the reason rather
  than silently relaxed
- **Libraries, ownership and social answer through the envelope** — 15 / 15 / 13 → 6 / 0 / 0,
  baseline **294 → 257**. The friend-request path needed care rather than conversion: it builds one
  anti-enumeration response and returns it from two places, so an unknown username is indistinguishable
  from a real one. `api_ok` already returns `(body, status)`, so the `, 200` at each return site had to
  go with it — and the lint's double-wrap guard would not have caught that form, because the value
  arrives through a variable rather than a literal call. `test_social_friends_enum.py` still passes.
  `library.py` keeps six on purpose, now annotated: three batch refusals carry the scan-queue
  `status: 'rejected'`, one `ok` is computed (`started > 0`, meaning "did any delete start"), and
  `admin_manage_libs.js` reads `data.status === 'success'` off another
- **AI assist, the user API and admin settings answer through the envelope** — 17 / 17 / 16 → 1 / 0 / 0,
  baseline **343 → 294**. `user.py`'s play-status responses keep their `status` key: there it is the
  game's own state (`beaten`, `unplayed`), not an envelope marker, and the same is true of AI config's
  `status: 'saved'`. `settings.py`'s `status: 'error'` **was** the marker and is gone — checked first
  that its only caller, the integrations template, reads `response.ok` and `data.message`, both of which
  `api_error` still provides. The one site left in `ai_assist.py` is annotated: `ollama_status()` reports
  `error` as *why* Ollama is unreachable on an otherwise fine 200, and `api_ok` pops `error`, so
  wrapping it would delete the field the endpoint exists to return
- **Acquire, companion client and emulator saves answer through the envelope** — **19 / 19 / 17 → 0**,
  baseline **398 → 343**. All three were single-shape files, so the conversion was mechanical; the two
  keys that needed a decision both stay as payload data — the acquire readiness `message`, and the
  delete-save `status: 'deleted'`, which is an outcome rather than an envelope marker
- **Three more surfaces answer through the envelope** — system settings **23 → 0**, cover art studio
  **21 → 0**, downloads **20 → 2**; baseline **460 → 398**. Downloads had the same three-guard opening
  (malformed uuid, missing game, no access) in three handlers, now one `_downloadable_game()`. Its two
  remaining sites are annotated: the download request's own `status` is data, and the missing-file
  refusal carries `code: 'path_missing'`, which `api/downloads.js` reads and which **`api_error` cannot
  carry — `code` is its own parameter for the error_code**. That is the second key, after `status`, the
  helper's signature blocks. Deleting a download request now answers with `error` as well as `message`,
  so the member finally sees "Download request not found" rather than a status code
- **The legacy `routes.py` answers through the envelope where it safely can** — **38 → 13**, baseline
  **485 → 460**. Four more handlers were passing `str(e)` to the browser; those log and answer with a
  sentence, including the three that stay on `jsonify`, because fixing a leak never required migrating
  the shape. The thirteen that remain are the `status` state machine `admin_manage_libs.js` drives —
  it branches on `'error'`, `'success'`, `'started'`, `'connected'`, `'completed'` and `'not_found'`,
  and four tests assert on it. There is also a structural reason they cannot move: **`api_error`'s own
  signature takes `status` as the HTTP code**, so it cannot carry a legacy `status` key at all.
  `api_ok` can, through its payload dict, which is why the success half of that family did migrate
- **The envelope lint also rejects a double-wrapped response.** `return api_ok({...}), 200` nests the
  `(body, status)` tuple the helper already built, and Flask rejects it — while compiling cleanly and
  carrying no legacy key, so neither the interpreter nor the call-site count notices. Caught twice
  while converting multi-line literals, where the closing `}), 200` survives the rewrite
- **Scan management answers through the envelope** — `scan.py` **43 → 7**, baseline **521 → 485**.
  Seven stay and are annotated where they sit: `status` there is the **scan-queue contract**, not the
  legacy marker — `scanQueuePolicy.js` documents it as `'queued' | 'started' | 'rejected'` and
  `admin_manage_scanjobs.js` branches on `status === 'rejected'`. The per-item `ok` inside each
  `results` list is untouched for the same reason: it answers "did this folder succeed", not "did the
  request succeed"
- **The envelope lint now rejects a response that is built and thrown away.** `api_ok`/`api_error`
  both build a response *and* return it, so a call in statement position means a handler computed a
  refusal and then honoured the request anyway. Not baselined — it is never legitimate. Found the hard
  way: a migration regex ate the `return` on eleven guards in one file, and exactly one of the eleven
  had a test covering that path, so the suite reported a single failure for eleven broken validators
- **Admin artwork answers through the envelope** — `routes_admin_ext/images.py` **37 → 0**, baseline
  **558 → 521**. Two handlers passed `str(e)` from a bare `except Exception` to the browser; those now
  log and answer with a sentence. The unwritable-`IMAGE_SAVE_PATH` refusals keep every field they
  carried — `image_save_path`, the zeroed counters, the `errors` list — because the Images page renders
  them to explain *why* nothing downloaded, and a refusal that drops them would just look broken
- **Library tools answer through the envelope** — `library_tools.py` **32 → 0**, baseline
  **590 → 558**. This was the `{'status': 'ok'}` family, the third of the five competing shapes and the
  one that needed checking rather than converting: `status` is a real field name as well as an envelope
  marker. Here all 27 were the marker (`'ok'` or `'error'` and nothing else), and the admin clients read
  `response.status` and `data.message || data.error` rather than the body's `status`, so dropping it is
  safe. `routes.py` keeps its own — the same key there carries genuine scan-job state (`starting`,
  `deleting_games`, `completed`), which is data
- **Admin discovery sections and zones answer through the envelope** — `routes_admin_ext/system.py`
  **40 → 0**, baseline **630 → 590**. Another single-family file: all 40 sites used `{success, error}`,
  which `api_error` still mirrors, so the admin SPA is unaffected. The seven `Internal server error`
  handlers were already doing the right thing — logging the exception and returning a generic sentence —
  so they only changed shape
- **Metadata providers answer through the envelope, and an upstream failure is now nameable** —
  `providers.py` **29 → 0**, baseline **659 → 630**. Five search endpoints refused a missing `q` in
  their own words and four spelled out the same "not configured" 503; both are one helper now, with
  `provider` still riding along as an envelope extra because the admin UI uses it to link to that
  integration's card. **`bad_gateway` (502) joins `ERROR_CODES`** — fifteen route sites across five
  files already returned a bare 502 with nothing to branch on, and "the provider answered badly" is a
  different operator action from "we broke" (`internal`) and from "the integration is switched off"
  (`unavailable`)
- **The admin user editor answers through the envelope** — `routes_admin_ext/users.py` **36 → 0**,
  baseline **695 → 659**. This file used the *other* legacy shape throughout — `{success, message}` at
  all 36 sites — which is exactly the case the envelope was designed to absorb without breaking
  anything: `api_error` still mirrors `message` and `success`, so the admin SPA reading them is
  unaffected. Six validator refusals in a row became one lazy `_first_refusal()` that takes callables
  rather than results, so `check_username_unique` still does not hit the database when the username was
  already rejected. The refusals inside conditional branches stay written out — one of those pairs mixes
  a 400 with a 403, and folding it into a single-code helper would have hidden that
- **Chat answers entirely through the envelope** — `chat.py` **38 → 0**, baseline **733 → 695**. Ten
  handlers answered a bare `'Not found'`, across four different causes; they are one
  `_refuse_not_found()` now, with the reason for the opacity stated once instead of being folklore —
  a 403 would confirm that a channel someone cannot see exists. Channel lookups collapse into
  `_visible_channel()` / `_active_channel()`. The `str(exc)` passthroughs are kept: unlike the raw
  system exceptions in `game.py`, the chat helpers raise `PermissionError`/`ValueError` carrying a
  sentence written for the member
- **A test could only pass once against the shared test database.**
  `test_chat_spaces_voice_acl.py` committed a game with a hardcoded unique `igdb_id`, and `conftest`'s
  `db_session` deliberately never rolls back — `drop_all` is commented out for speed, so rows survive
  the run. The first run left the row behind and every later run died on a `UniqueViolation` that looks
  nothing like its cause. Now derives the id the way `test_library_health_pulse` already did
- **Chat spaces answers entirely through the envelope** — `chat_spaces_api.py` **28 → 0**, baseline
  **761 → 733**, and `jsonify` is no longer imported there at all. Seven handlers opened with the same
  "space not found" 404, one of which also rejected an archived space; `_refuse_missing_space()` carries
  both so the two wordings cannot drift. The deliberate white lie stays: a child account asking for a
  voice channel that is not child-safe still gets "Voice channel not found" rather than a 403, because
  the refusal should not confirm the channel exists
- **The game API answers through the envelope** — `routes_apis/game.py` **41 → 6**, baseline
  **796 → 761**. Five handlers shared the "load the game, 404, check access, 403" opening and had
  already drifted — the details endpoint said "Access denied" where the other four said "Forbidden",
  for the identical check — so that is one `_refuse_inaccessible_game()` now. **Four handlers were
  handing raw exception text to the browser** (`str(e)` from a failed commit, a library move, an IGDB
  id lookup), which can carry filesystem paths; those go to the log and the browser gets a sentence.
  The six that stay are recorded on purpose and annotated in place: five batch endpoints answer
  `ok: len(errors) == 0`, which means *"did every item succeed"* rather than *"did the request
  succeed"* — the SPA reads `data.ok !== false` to flag a partial batch, so routing those through
  `api_ok` would stamp them `True` and hide the failures
- **Cheats answers entirely through the envelope** — `emulator_cheats.py` **25 → 0**, baseline
  **821 → 796**. Five handlers shared the same four-line "load the game, 404, check access, 403"
  opening, now one `_accessible_game()`. The `cheat_surface` key both refusals carry — the one the
  Cheats and PC-cheats panels mount on — rides through as an envelope extra, so the surface-mismatch
  responses keep telling the client which panel belongs there
- **Moving the tile-size slider and navigating away left two timers running.** Neither was ever
  cleared: the transition-suppression class lives on `<html>` rather than on anything React unmounts, so
  leaving the library mid-drag stripped the tile-size transition for the rest of the session, and the
  debounced preference save fired from an unmounted component. The class comes off on unmount and the
  owed save is **flushed rather than dropped**, so the drag that was just made still persists
- **The admin SPA had the same duplication, one layer thinner.** `adminApi.js` was already the shared
  fetch module, but `SupportInboxPage` kept its own `csrfToken()`, `AnnouncementsPage` kept a whole
  private `postJson` / `getJson` pair — missing the 401→`/login` redirect every other admin call has —
  and **eleven** sites built the `X-CSRFToken` header by hand, three of them inside `adminApi.js`
  itself. All of it now goes through `csrfHeaders()`. The four error paths in that module also threw a
  bare `Error(message)`, so a page could show the sentence but could not tell a 403 from a 500;
  `adminError()` keeps `status` and `error_code` on the Error. Unlike the member app, the narrow
  meta-tag-only token lookup was **not** an active bug here — `base_admin.html` always renders the meta
  tag — so widening it is consistency rather than a fix. `ops-glance` was already clean
- **The CSS token ratchet could not be run locally on Windows.** `cssTokenLint.test.js` died with
  `SyntaxError: Invalid or unexpected token` before collecting a single test, because `.gitattributes`
  said only `* text=auto` — so a Windows checkout got `scripts/css-token-lint.mjs` with CRLF, and Vite's
  transform rejects a CRLF `.mjs` (sibling `.js` files are fine; it is specific to the extension). CI
  checks out LF and never saw it, so the gate was working *there* while a local `npm test` was red for a
  reason unrelated to whatever you had changed — the surest way to teach people to ignore a failing
  suite. `*.mjs text eol=lf` pins it and the four `.mjs` files are re-materialised
- **The unmatched-folder AJAX path never rolled back its failed transaction** — `db.session.rollback()`
  sat after the `return`, so only the non-AJAX branch reached it — and it handed the raw SQLAlchemy
  error text to the browser. The rollback now runs before either branch returns, and the exception
  detail goes to the log while the browser gets a sentence
- **Success responses were missing the `error` and `error_code` keys the envelope promises.** `api_ok`
  stripped them and never put them back, so a client reading `data.error_code` got `undefined` on the
  way through and a real token on the way out. They are present and `null` on success now, which is what
  the contract said all along
- **A completed theme reset stayed invisible for up to an hour** — the reason a run of CSS fixes looked
  like they never landed. `asgi.py` served every static file with `public, max-age=3600` and **no
  validator** (no ETag, no `Last-Modified`), while Reset Themes rewrites
  `static/library/themes/<theme>/…` *in place* behind an identical URL. Nothing about the request
  changed, so the browser cache answered for the full hour and only a hard refresh appeared to fix it.
  Both halves are closed: `theme_asset` appends a version derived from the file's mtime and size so
  replaced bytes produce a new URL (memoised, since a page links a few dozen of these and the tree can
  sit on a network path — Reset Themes clears the memo, which is what makes a reset visible), and the
  static handler serves `/static/library/themes/` with `no-cache` so even an unversioned reference
  revalidates. Hashed SPA bundles, images and fonts are content-addressed and keep the hour
- **One scan announced itself several times.** New-game alerts coalesce into a five-second window, so
  any pause longer than that — a slow scrape, a large file, a rate-limited provider — flushed the digest
  mid-scan and announced a library that was still filling, producing a run of "N games added" alerts with
  different Ns. Scan completion was the signal that was missing: `flush_library_add_digest()` is now
  called when the job is marked Completed, cancelling the pending timer and emitting once with the
  finished count. Safe when nothing is pending, and wrapped so a notification failure can never fail a
  completed scan
- **Tile menus rendered underneath the tiles below them.** Virtual rows are absolutely positioned *and
  transformed*, and a transform creates a stacking context — which trapped `.game-card`'s `z-index: 20`
  inside its own row, so the next row painted over the open menu. That is why raising the card read as a
  correct fix and did nothing, and why it only ever happened in the library grid. The row is the level
  the menu lives at, so the row is what gets raised, scoped to `:has(overlay-open)` so rows never
  otherwise reorder
- **Dead space above and below library tiles, with pagination pushed far down.**
  `estimateGridRowHeight()` returned the bare cover height; the plain grid gets its row spacing from
  `gap` for free, but virtual rows are absolutely positioned, so that number *is* the spacing. Rows
  stacked flush and `getTotalSize()` ran short by one gap per row. The estimate now includes the gap and
  the row carries it as padding, so the measured height agrees
- **Top-right tile buttons were hard to see and ignored the theme** — flat `rgba(0,0,0,.7)` on a white
  hairline with a fixed white glyph, which vanished over light cover art. Repointed at `--od-surface` /
  `--od-border` / `--od-text`, and the menu offset now derives from the same stride as the button stack
  instead of a magic `82px`, so hiding or adding a control moves the menu with it
- **The scroll pair floated in a box instead of aligning to the rail.** `chrome/ScrollJump.css` had
  already been rewritten to sit in the rail footer, but a duplicate in `od-chrome.css` won on
  specificity and kept the old fixed-position bordered design. The duplicate is gone. The selection bar
  and filter panel also docked at a literal `3.25rem` — the comfortable-density top bar height — so they
  detached and floated over the tiles on compact; both read `--od-topbar-h` now
- **The Help quick-nav chips and section headers had no focus indicator**, clearing their outline and
  leaning on a treatment hover already produces, so a keyboard user could not tell focus from hover. Same
  visible ring as everywhere else now; the panel radius became a declared token rather than a raw `14px`
- **An empty News announcements panel held a column permanently.** `announcements` is an array, so
  `announcements &&` was true when empty and rendered a heading, a zero count and "No announcements yet."
  The empty state survives on the Admins tab, where the section *is* the page and silence would read as a
  failed load rather than an empty one
- **Emulated games ran far too fast with broken audio.** Nothing measured the display refresh rate:
  RetroArch defaults `video_refresh_rate` to 60 and `video_vsync` paces to rAF, so a 120/144/165Hz
  monitor ran the core **2–2.75× too fast**. `measureRefreshHz()` now samples 32 frames (median, with a
  hidden-tab guard) and writes the real rate. **Unverified on hardware — needs a >60Hz display**, since
  a 60Hz panel is exactly the case the old default already got right
- **Firmware you added did not appear.** `list_bios_files` was a flat `os.listdir` that skipped
  directories, so per-system sets (`bios/psx/`, `bios/saturn/`) left a populated volume reading as
  empty. Nested files are found, and *present but misplaced* is now reported distinctly from *absent* —
  libretro cores read the system root, so the two need different fixes
- **A duplicated settings row would have locked everyone out of login**
- **Firmware upload never sent a CSRF token**
- Oversized cover uploads crashed on Pillow 10+
- Upgrading from the legacy quality-profile format 404'd on first edit
- A completed setup recorded itself as parked on Features
- Collection detail rendered with no name under the new chrome
- The scan path used a single scraper source instead of finishing the cascade
- Tile hover was effectively invisible
- **Seven controls had no visible keyboard focus.** The show/hide password toggle removed its focus
  outline and put nothing back — on a field whose contents are hidden too — and five others (admin top
  bar links, theme links, scan filter chips, account nav, loading-motif specimens) shared one rule with
  `:hover`, so a focused control and a hovered one looked identical. Account nav was the worst: that
  same styling is its "current page" state, so focus and "you are already here" were the same picture
- **Disabled chrome buttons looked and behaved like live ones.** `.od-cbtn` had no disabled styling at
  all, so "Mark all read" with nothing unread, refresh while refreshing, and delete mid-delete were
  indistinguishable from working buttons — and still lit up on hover, so the one control that would not
  respond was the one inviting the click
- **Background workers shared the request's database session.** Six sites paired
  `@copy_current_request_context` with a raw `Thread`, which carries the request's session onto the new
  thread — including library deletion, which walks every game committing repeatedly. Replaced by
  `run_in_background()` ([oneirodex/utils/background.py](oneirodex/utils/background.py)), which runs the
  worker in its own `app_context` and so its own session, and logs failures against a named task instead
  of a bare traceback. None of these workers ever wanted a request context; the decorator was handing
  them one they did not use, and the shared session came along with it. Two sites also passed ORM objects
  or read attributes from the thread — those now snapshot ids and re-fetch. A leaked deletion worker was
  the cause of the flaky test suite, and it was masking a pagination bug that is now fixed too

### Removed
- **The classic `/admin/manage_users` editor**, at every layer — rail entry, page link, route resolver,
  Flask route, template, CSS and JS. The React roster at `/admin/users` is the only user editor; the
  invites page now points there. **A bookmark to the old path will 404.**
- **The admin theme picker and `POST /admin/themes/apply`** — grid, fetch and handler. Theme choice is
  Preferences' job; see *Changed*. The 16 tests that covered the route are rewritten as retirement
  guards rather than deleted, on the principle the files already had: "gone" is a contract worth
  asserting
- `templates/settings/settings_panel.html` — `/settings_panel` renders `modal_preferences.html`, so the
  file was rendered by nothing while holding a third copy of the theme picker, element ids and all
- The last SharewareZ-era leftover in code (`get_warez_folder_usage()`)

### Security
- **Child ACL on tokens, Acquire, and companion commands.** Session-cookie deny for `write:download` / `write:library` / `admin` now also applies to Bearer tokens, so an already-minted companion secret cannot be used by a child. Children cannot create those scopes (including the Desktop companion preset); Acquire search returns 403; `POST /api/client/commands` for download/install/update/uninstall/patch/mod-pack requires `write:download`. Thin-client tokens still work.
- **WebRetro front end is MIT.** Upstream LICENSE (Copyright (c) 2021 BinBashBanana) is in `static/vendor/webretro/LICENSE`; third-party notices no longer leave it unconfirmed. Libretro cores stay operator-provisioned.
- **DataTables and Cropper.js no longer load on every classic page.** Member `base.html` and the admin shell dropped them; Cropper is on admin library-create, DataTables on logs and download requests. jQuery stays for toast notify.
- **Provider cover fetch follows the same SSRF gate as `download_image`.** IGDB / SteamGridDB / GiantBomb / Meta Quest `fetch_image` went through raw `requests.get`. They now use `fetch_outbound_image` (`http_safe.safe_get` + `validate_user_outbound_http_url` on every redirect hop).
- **Outbound fetches pin the address that passed the SSRF check.** `http_safe.safe_request` connects to the resolved IP and puts the original hostname on `Host` / SNI, so a DNS rebind between check and connect cannot steer the socket onto loopback or link-local. Homelab `ALLOW_PRIVATE_LAN_URLS` still reaches RFC1918 connectors.
- **Classic pages no longer ship executable inline `<script>` or `onclick=`.** Jinja interpolations moved to JSON tags, `data-*`, or `<template>` islands; the JS lives under `static/js`. **CSP enforces by default** (`CSP_ENFORCE=true`). WebRetro WASM is a native `/static/*` document with baseline headers only, so Flask `script-src` is `'self'`. Set `CSP_ENFORCE=false` to report-only.
- **Newsletter no longer depends on Flask-Mail or the CKEditor CDN.** Send uses `smtp.send_email_quiet` like invites; the compose page is a textarea. CSP no longer allowlists `cdn.ckeditor.com`.
- **Edit Images no longer interpolates upload URLs into `innerHTML`.** Needs **Reset Default Themes** so the theme-volume copy of `game_edit_images.js` refreshes.

## [1.0.0-beta] — 2026-08-06

First beta of the 1.0 line. Everything previously tracked as *Unreleased* is
part of this release; the version was also unified — `VERSION`, `app_version`,
both SPA packages, the desktop client, the Compose image tag and the OpenAPI
contract had drifted across `0.1.0` and `0.2.0` and now all read `1.0.0-beta`.

> The desktop `tauri.conf.json` carries plain `1.0.0`: the Windows MSI installer
> requires a three-part numeric version and rejects a prerelease suffix.

### Breaking

- **`DATA_FOLDER_WAREZ` removed.** The deprecated alias, its `config.py` fallback, and a **live Compose volume fallback** are all gone; only `DATA_FOLDER_GAMES` is read. A deploy whose `.env` still sets only the old key will start with **nothing mounted at `/storage`** — rename the key before redeploying. Also dropped from `.env.example`, `.env.docker.example`, `.env.unraid.example`, and `install-linux.sh`.

### Security

- **Chat @mention fan-out leaked DM content to non-members.** The mention notifier matched *any* user whose name appeared in a message and skipped only those who were muted **members**, so a non-member matching the name was notified with the message body — including in DMs they had no access to. Membership is now required before a mention notification is sent.
- **LiveKit room authorization was name-shaped, not access-checked.** `user_may_join_room` only inspected the room-name string, so any authenticated user could mint a token for any room — including `household:party:<game-uuid>` rooms, whose UUIDs are visible in game-details URLs. Every room name now resolves to a real access check (`voice:<id>` → space membership · `household:party:<uuid>` → game access · `household:lobby` → non-child), and **anything unrecognised is denied** rather than allowed through.

### Added

- **Health probes** — unauthenticated `GET /healthz` (liveness) and `GET /readyz` (DB + startup init); Compose `healthcheck` uses `/readyz` instead of `/` — [docker-compose-deploy.md](docs/runbooks/docker-compose-deploy.md)
- **Ops services pulse** — Admin Ops summary includes LiveKit, malware/ClamAV, companion heartbeats, and scan/download queues — contract: [ops-summary.md](docs/admin/ops-summary.md)
- **Observability stub** — commented Compose `# profile: observability` + [observability-profile.md](docs/runbooks/observability-profile.md) (Prometheus not required)
- **CI test gate** — `.github/workflows/ci-tests.yml` (pytest core + member-app vitest)
- **Library grid virtualization** — `@tanstack/react-virtual` in member-app `GameGrid`
- **Command palette** — member SPA Ctrl/Cmd+K (`cmdk`) for nav + Preferences
- **Desktop secure token store** — Windows Credential Manager / OS keyring via Tauri (`keychain`); scrub plaintext token from `config.json`
- **Icon packs** (Outline, Filled, Duotone, Pixel, Soft, Mono) — orthogonal to color themes; Preferences chips + `data-icon-pack` CSS; see [preferences-themes.md](docs/user/preferences-themes.md)
- Lite social (friends, Activity poll) + community chat URL; WebRetro save/cheat bridge; NZBGet in Acquire
- Security suite P0/P1 hardening + `tests/test_security_suite.py`
- **Wave 14–17 social:** presence, Activity SSE, profiles, notifications, DMs, household channels, @mentions, mute, reactions, search, threads, custom emoji (max 20), LiveKit voice lobby + spectator
- **Friends companion:** stay-open dock · `/social-companion` pop-out · Big Picture **Y** · desktop always-on-top friends window
- **Sec-B:** `ALLOW_PRIVATE_LAN_URLS`, `OIDC_LOCK_ROLES`, Bearer-only client lifecycle POST
- **Admin Users SPA** roster at `/admin/users` (classic editor `/admin/manage_users`); live Scans status polling; **Admin → Features** toggles (setup + ops)
- **Malware scan** (`ENABLE_MALWARE_SCAN`, ClamAV + heuristics) — default on when configured
- **Multi-region set completeness** chips via `set_completion_regions` on Systems
- ROM language / translation-patch hooks · free-games News shelf · WebRetro save polish
- Proxy login rate-limit runbook — `docs/runbooks/login-rate-limit-proxy.md`
- **Legal free sample ROMs** — `samples/free-roms/` + `scripts/fetch-free-roms.py` (NES/GB/GBA/Genesis/Atari 2600)
- **Docs media capture** — Playwright recipe `scripts/capture_docs_media.py` · screenshots + `docs/media/video/product-tour.webm` — [CAPTURE.md](docs/assets/readme/CAPTURE.md)
- **W23 — Spaces (servers with their own channels)** — `ChatSpace` / `ChatSpaceMember` / `ChatSpaceInvite`; `household` (everyone) vs `invite` (scoped, genuinely invisible to non-members) visibility; text **and** voice channels per space; invite codes with revoke; space rail UI — [social-and-voice.md](docs/user/social-and-voice.md#spaces-servers-with-their-own-channels)
- **W25 — Storefront Discover** — `curated_for_you` (unplayed titles in genres the member favourites, excluding what they already picked) and `upcoming` (release dates still ahead, reusing Calendar data — no new scraping) shelves; `hero` / `carousel` / `shelf` layouts; **shelves as scheduled events** via `starts_at` / `ends_at`; admin schedule API. Curation uses on-box signals only — no external recommender, nothing leaving the box. Empty shelves hide rather than pad — [discover-sections.md](docs/admin/discover-sections.md)
- **Related media on a game** — adaptations, tie-ins, novelisations, documentaries, soundtracks as a popup **before** screenshots and trailers. Context, not a tracker: no watched/progress/rating fields exist on the model, and download-shaped links are refused — [library-and-systems.md](docs/user/library-and-systems.md#related-media)
- **Theme fonts** — era-appropriate faces (8-bit · compact pixel · arcade · 32-bit/disc · CRT terminal) mapped per system by **era, not brand**; admin upload with extension allowlist, size cap, and magic-byte validation; operator drop-ins offered beside the built-ins. Manufacturer typefaces are **not** shipped, and the OFL font files are operator-supplied — `installed: false` is reported honestly so a picker can say so — [theme-fonts-and-images.md](docs/admin/theme-fonts-and-images.md)
- **Batch artwork upload** — drop a folder of prepared art; files match games by `<uuid>` or `<uuid>_<kind>`; per-file outcomes reported so one bad file cannot sink the batch
- **FEAT-D1 scan freshness** — check version / updates / DLC after a scan; **off by default** (`SCAN_CHECK_FRESHNESS`) because each check is outbound store traffic, capped by `SCAN_FRESHNESS_LIMIT` (50)
- **FEAT-D2 PC cheat notes** — notes, not a trainer: console command / config edit / save field / launch flag / note. Never writes a game binary, never injects into a process
- **FEAT-D3 generated cover art** — self-hosted A1111-compatible endpoint (AUTOMATIC1111 / SD.Next / Forge); **off by default**, nothing leaves your network; regenerating replaces only the previous *generated* image so hand-picked art is never clobbered; `comfyui` engine raises an honest "not implemented" rather than silently doing nothing
- **FEAT-D5 play rooms** — per-system rooms grouped by **setting** (CRT living room · arcade cabinet · handheld · disc era · desk) rather than by brand
- **FEAT-D6** — seamless free-game claim when a store is linked
- **Emulator BIOS manifest + runbook** — [emulator-bios.md](docs/runbooks/emulator-bios.md)
- 15 missing console platforms added to `LibraryPlatform` (now 72)
- **Sortable admin tables** (`DataTable`) — asc → desc → clear, numeric-aware, nulls last in both directions, never mutates the caller's array

### Changed

- **BE-DET-9 Fandom alias registry** — Soft alias · series · remaster · regional EN↔JP · soft-title adjacency expand search variants + proposal ranking · propose-first soft paths · hard auto-identify ≥**0.92** · **QA PASS 65/65** · fixture pack 50 soft — [libraries-and-scans.md](docs/admin/libraries-and-scans.md)
- **BE-DET-8 Arcade / Neo Geo AES** — Set-folder peel (dump or MAME/FBNeo set basename) · propose-first on large ARCADE / compact set names · AES≠CD TGDB hard guard · threshold **0.92** · **QA PASS 141/141** (peel+Stage E) · be_det8 **14/14** — [libraries-and-scans.md](docs/admin/libraries-and-scans.md) · [libraries-and-scans.md](docs/admin/libraries-and-scans.md)
- **UID-004 Search name** — Admin Dupe glance + Unmatched operator label **Amend naming** → **Search name** (labels · tooltips · toasts); Kind Soft title/Utility intact — [libraries-and-scans.md](docs/admin/libraries-and-scans.md#unmatched-folders)
- **UID-016 Dupe side-by-side Compare** — Admin Dupe glance + Unmatched show This folder | Library game columns (path · size · date); soft-read UI + Backend null-safe `size_bytes`/mtime on list/`matched_game` (library from Game; folder size null until denorm) — [libraries-and-scans.md](docs/admin/libraries-and-scans.md#unmatched-folders)
- **Desktop distribution — unsigned only** — Windows code-signing certs will never be pursued; CI no longer has an optional `signtool` step — [desktop-code-signing.md](docs/runbooks/desktop-code-signing.md)
- Pin `requirements.txt` with `==` versions for reproducible 1.0 builds; Compose local image tag `oneirodex:0.2.0` (matches `app_version`)
- **OpenAPI / semver hygiene** — `docs/openapi/openapi.json` `info.version` **0.2.0** aligned with `app_version` / Compose image tag
- **Default `UVICORN_WORKERS=1`** in Docker (`startweb-docker.sh`, Compose, `.env*.example`); override to 2+ still allowed
- **Two-bar chrome (UIR).** One `AppBar` for identity and destinations, one `ContextBar` under it for what the current page can do. Page titles and ledes retire under `data-chrome="v2"` — a heading that says "Library" while you are looking at the library is the least useful pixel on the page — and header *actions* stay put until each page moves them in. Library, News, Notifications and Calendar have moved: their hand-rolled tab strips are now bar two's segmented control, and Calendar's two window selects are a badged popover. Admin's Jinja renders the same bars from the same stylesheet, pinned by `tests/test_chrome_parity.py`, because the two SPA builds cannot import from each other. Behind `ENABLE_NEW_CHROME` until every page has adopted it — [getting-started.md](docs/user/getting-started.md) (two-bar chrome)
- **Member SPA rebrand (wave 1):** browse routes (Discover, Library, Favorites, Downloads) serve a React Router shell from `frontend/member-app` (`member-app.js`), with Oneirodex top nav, design tokens, and Docker multi-stage build of `/static/dist/member-app/`
- Docs: progress, bug triage, preferences/themes, security, social-av plans; Discord/webhook promises excised; peer catalogs kept private
- Mobile density: FilterBar + PaginationBar + Chat touch targets ≤900px
- WebRetro cloud saves: export retries, `.mcr`/`.sav` pick, auto `_cmd_load_state` when available
- Tile size: continuous 0–100% slider (legacy S/M/L/XL mapped)

### Fixed

- **Steam metadata was never mapped onto games.** `storesearch` hardcoded `summary=None`, `appdetails` dropped genres / developer / publisher / release date, and Stage D called no enrichment at all — so a Steam-identified import arrived with empty checkboxes and no summary. Added a single mapper with fill-don't-clobber semantics plus a backfill endpoint for rows already imported.
- **The scan path still asked Steam and nothing else.** The multi-source cascade shipped wired into store/software identify and the repair endpoint, but the ordinary IGDB scan — how nearly every title arrives — kept calling the Steam-only enricher. Steam has no SNES ROM, so console libraries scanned in blank exactly as before. `enrich_game_all_sources` now runs the Steam pass only for PC-family platforms and continues through GOG/Epic/itch/Giant Bomb/MobyGames/RAWG/TheGamesDB while `summary`, `genres` or `developer` are still empty. The cascade gained a `skip` argument so Steam is not queried twice per title (also applied to the two older callers, which both hydrated by App ID and then re-searched Steam by name).
- **Emulated audio ran fast and glitchy.** `audio_max_timing_skew` was `0.15` — three times the usual `0.05` — with no `audio_sync`, so audio chased the browser's 60Hz vsync against NTSC's 60.098Hz and was repeatedly yanked back. Now `audio_sync` + `audio_rate_control` with a 0.005 delta and standard skew — [browser-play.md](docs/user/browser-play.md#audiovideo-tuning--wasm-limits-snes-and-friends)
- **`chat_spaces` migration omitted `created_at`** and so silently no-op'd its own Household adoption step (`updateschema.py` swallows per-statement errors)
- **BE-DET-10 image kinds:** 6 of the 8 kinds had no UI surface at all
- Tile control stack, badge corner clearance, overflow-*measured* "Show more" (was a 420-char guess against an 8-line CSS clamp), and page-size handling
- Cover title legibility (FEAT-D4): minimum title size floor raised from 14px, plus editable headline / subtitle and a clamped `title_scale`
- Setup wizard mid-flow redirect: step map includes Features (3) + IGDB (4); `/setup` no longer claims “already completed” while wizard is in progress
- `InitManager` back-compat alias for `InitializationManager` (setup seed helpers)
- Admin Features template extends `base_admin.html`; Integrations community chat POST route restored (`admin2.community_chat_settings`)
- Admin SPA `hasLegacyBody` detects `.od-admin-card` so Features Jinja is not pushed below an empty React hub
- `admin_required` role normalization; honest `/playromtest` messaging
- Docker Compose forces `DATABASE_URL` host `db` (stops Unraid `.env` `@localhost` loops)
- Entrypoint rewrites loopback DB URLs inside containers
- Local image tag `oneirodex:0.2.0` (matches `app_version`; no Docker Hub pull required for local compose)
- Env examples / NAS deploy docs clarified for Compose vs native installs

### Removed

- Discord webhook / bot integration (use Support inbox + in-app admin alerts)

### Emulation honesty

- **Browser vs companion** — in-browser Play only for systems with present WebRetro cores; heavy systems (GC/Wii/Dreamcast/3DS/PS2/Vita) are companion-preferred — no fake Play-in-browser CTA.
- **Deferred WASM** — PCE / Commodore / DOS browser unlock is discover-on-disk / operator-vendored, not a claim that every core ships in the image.
- **No scrape** — no romhacking.net (or similar) scrape; reference DATs are operator-uploaded; DRM storefronts stay ownership register-only.

### Still operator-owned

- Live Authentik smoke (operator secrets) — OIDC stays **opt-in** (`OIDC_ENABLED` off by default)
- Native Quest APK (PWA MVP ships in 0.1.0)
- Publish optional Hub image `cephyrixzyth/oneirodex` when ready
- ClamAV daemon reachability for malware scan; LiveKit compose profile for voice; deferred WebRetro WASM (PCE/VICE/DOS)
- Optional Compose `observability` profile (Prometheus/Grafana) — stub only; see [observability-profile.md](docs/runbooks/observability-profile.md)

## [0.1.0] — 2026-07-24

First milestone release on the `feature/roadmap-q1-foundation` track (Oneirodex rebrand + gap close).

### Added

- Oneirodex package cutover (`oneirodex/`), Docker image `cephyrixzyth/oneirodex`
- Optional *arr module (Prowlarr/Jackett + qBittorrent) and **arr→hardlink** pipeline (triple-gated)
- Release calendar, quality profiles, GiantBomb/PCGW providers
- Detail-page layout editor (order/visibility)
- Ollama AI assist + gated **auto-apply** rename (`ENABLE_AI_AUTO_APPLY`)
- Hardlink preview/apply helpers
- VR / Quest **PWA** browse at `/vr`
- OIDC / Authentik SSO (optional; local username/password always works)
- Desktop companion (Tauri) + signing runbook/CI hooks (later: unsigned-only product stance)
- Emulator save sync options, deeper en/es i18n, SVG playtime share cards
- Strategy docs, runbooks, OpenAPI artifact under `docs/`

### Changed

- Docker Compose now passes optional module flags (AI, VR, arr, OIDC, hardlinks)
- Setup and Integrations copy clarify that Authentik is optional for local installs

### Security / ops

- Hardlink and AI apply remain feature-flagged and path-sandboxed
- `SECRET_KEY` required; container refuses the placeholder

[Unreleased]: https://github.com/cephyrixzyth/oneirodex/compare/v1.1.2...HEAD
[1.1.2]: https://github.com/cephyrixzyth/oneirodex/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/cephyrixzyth/oneirodex/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/cephyrixzyth/oneirodex/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/cephyrixzyth/oneirodex/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/cephyrixzyth/oneirodex/releases/tag/v1.0.0
[1.0.0-beta]: https://github.com/cephyrixzyth/oneirodex/releases/tag/v1.0.0-beta
[0.1.0]: https://github.com/cephyrixzyth/oneirodex/releases/tag/v0.1.0
