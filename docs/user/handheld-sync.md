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
   # SOURCE='mix'                             # favorites, then the best of every system
   # FIT='60'                                 # stop at this many GB
   # CFW='muos'                              # default: detected
   ```

3. Run it. The first run shows a pairing code. Open **Pair a device** in Oneirodex (or `<server>/pair`), enter the code and approve. The handheld gets its own token (preset *Handheld*: library, downloads and saves only), stored in `oneirodex.conf`. Revoke it any time under **Account → API tokens**.

## Fill a card

`SOURCE='mix'` takes your favorites first and then the best rated games of every system in turn, so one system does not fill the card. `FIT='60'` stops at 60 GB, with any source; a game too big for the room that is left is passed over for smaller ones. Set it a little under the size on the card, and leave room for saves and for archives, which take more space once they are unpacked.

The script never deletes a game. If you change the source, remove the games you no longer want yourself.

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
- The manifest endpoint is `GET /api/handheld/manifest?cfw=muos|knulli&source=favorites|mix|collection:<uuid>&fit=<GB>` and answers in tab-separated text, one line per ROM and per save.

## Apps made for a RomM server

Several ready-made apps for handhelds, phones and firmwares know how to talk to a RomM server. Oneirodex can answer them in the same way, so you can use such an app in place of the script.

1. An admin sets `ENABLE_HANDHELD_APPS=true` and restarts Oneirodex. It is off by default.
2. Open **Account → Consoles → Apps on a handheld**, name the device and create a password.
3. In the app, enter the server address, your user name and that password. Your normal password does not work there, so two-factor sign-in is not stepped around.

The app sees the systems and games your account can open, your favorites and the collections you can see. It can download games and stop and continue a download; a game made of several files comes as a zip. Battery saves are the same ones browser play and the script use, with older versions kept. Save states, firmware files, changes to the library and deleting saves are refused.

Child accounts cannot use it. To cut a device off, revoke it under **Account → API tokens**. Apps send the password with every request, so use the `https://` address outside your home. This covers what the interface's 4.5 version describes; no app has been tested on a real handheld yet, so tell us which one works for you and which does not.
