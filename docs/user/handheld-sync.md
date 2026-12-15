# Handheld sync (muOS and KNULLI)

A handheld running **muOS** or **KNULLI** can carry the games in your Oneirodex favorites, or one collection, and keep their battery saves in step with the server. A game you start in browser play continues on the handheld, and the other way round.

The client is one shell script, [`clients/handheld/oneirodex-sync.sh`](../../clients/handheld/oneirodex-sync.sh). It needs only `sh` and `curl`, which both firmwares ship.

## Install

1. Copy `oneirodex-sync.sh` to the handheld's SD card:
   - **KNULLI:** `/userdata/roms/ports/Oneirodex Sync.sh` (it then shows under Ports).
   - **muOS:** a folder under `MUOS/application/` with the script saved as `mux_launch.sh`, or run it from the terminal.
2. Beside it, create `oneirodex.conf` with your server address:

   ```sh
   SERVER='http://nas.lan:8080'
   # SOURCE='collection:<collection uuid>'   # default: your favorites
   # CFW='muos'                              # default: detected
   ```

3. Run it. The first run shows a pairing code. Open **Pair a device** in Oneirodex (or `<server>/pair`), enter the code and approve. The handheld gets its own token (preset *Handheld*: library, downloads and saves only), stored in `oneirodex.conf`. Revoke it any time under **Account → API tokens**.

## What a sync does

- Lists the games in the source whose system a handheld plays (NES through PlayStation and PSP, Sega, Atari, PC Engine, Neo Geo and other classics). PC and modern consoles are skipped.
- Downloads missing ROMs into the firmware's folders: `/userdata/roms/<system>` on KNULLI, `ROMS/<system>` on muOS. A file already there with the right size is left alone. Archives come the same way browser play gets them, unpacked; multi-track discs arrive as one `.zip`, which not every core opens.
- Syncs battery saves (`.srm`) with the same server slot browser play uses:
  - changed only on the handheld: uploaded;
  - changed only on the server: downloaded;
  - changed on both, or present on both the first time: the handheld's file is kept and the server's is saved beside it as `<game>.srm.server`. Rename it over the `.srm` if you want that one. The next change on the handheld replaces the server copy.
- muOS keeps saves per emulator core, so a server save can only be placed once that game has been started on the handheld at least once.

Save states are not synced; battery saves from the same libretro core are compatible between browser play and the handheld, but different cores may use different formats.

The script keeps what it has synced in a `.oneirodex` folder beside it. Delete that folder to start over.

## For admins

- Battery-save upload follows the server's emulator save-sync switch. With save sync off, ROMs still copy and saves are left alone.
- Child accounts cannot hold download permission, so a child's handheld can sync saves but not ROMs.
- The manifest endpoint is `GET /api/handheld/manifest?cfw=muos|knulli&source=favorites|collection:<uuid>` and answers in tab-separated text, one line per ROM and per save.
