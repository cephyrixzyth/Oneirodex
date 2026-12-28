# RetroArch cloud saves

RetroArch has Cloud Sync built in. Point it at Oneirodex and its saves follow you between every device that runs RetroArch, and into browser play.

## Set up a device

1. In Oneirodex, open the account menu, then **Save sync**. Name the device and choose **Create device password**. The page shows the server address, your username and the password. The password is shown once.
2. On the device, open RetroArch and go to **Settings → Saving → Cloud Sync**:
   - **Enable Cloud Sync:** on
   - **Cloud Sync Backend:** webdav
   - **Cloud Storage URL:** the server address, for example `http://nas.lan:8080/api/retroarch/`
   - **Username** and **Password:** as shown
   - **Sync Saves:** on. Leave **Sync Configs** off unless you want the same settings on every device. Thumbnails and system files are not accepted.
3. Close and reopen RetroArch. It syncs when it starts and when a game is closed, or when you choose **Sync Now**.

Make one password per device. To cut a device off, revoke its entry under **Account → API tokens**. A device password can only reach saves; your account password is not accepted here.

Over plain `http://` the password can be read by others on the same network. Use `https://` when the server is reachable from outside your home.

## What is shared with browser play

A battery save (`.srm`) goes to the game whose file name matches, and becomes that game's battery save in Oneirodex. Play in the browser and the next RetroArch sync brings it to the device; play on the device and the browser has it. If two games have the same file name, the save is stored but not tied to a game.

Save states and configuration files are kept for your other devices. Browser play does not load RetroArch's states, because each core version writes its own format.

## When there are two saves

The first time a device brings a save for a game that already has a different one in Oneirodex, neither is replaced. The game page shows both side by side with device, time, size and playtime:

- **Use the device's:** it becomes the battery save, and the other stays in the history.
- **Use Oneirodex's:** the device gets it on its next sync, and the device's copy stays in the history.
- **Keep both apart:** the device keeps its own save and the two are not joined.

If two devices were both played while one was offline, RetroArch itself reports a conflict on the second one and leaves both saves alone. To take the save from Oneirodex, rename or delete the device's own file and sync again; [RetroArch's guide](https://docs.libretro.com/guides/retroarch-cloud-sync/) also covers keeping the device's.

Deleting a save on a device removes it from your other devices, not from the game in Oneirodex.

## Timeline and playthroughs

The game page lists every kept save under **Save timeline**: browser saves, RetroArch files and PC saves, with the device each came from. **Restore** puts an earlier one back, and what it replaces is kept.

**New playthrough** starts a second run from your current save. Each playthrough has its own battery save and its own place, up to six per game. Switching puts the current one away and brings the other back, and a linked RetroArch device follows on its next sync. A pinned playthrough cannot be deleted. Named saves are shared by all playthroughs.

## Memory cards

When RetroArch syncs a PlayStation memory card (`.srm` or `.mcr` of 128 KB) or a PlayStation 2 card (`.ps2`), **Account → Save sync** lists the saves on it with the game each belongs to. **Download** gives you one save as a `.mcs` (PlayStation) or `.psu` (PlayStation 2) file, which memory card managers can import into another card.

## Use a save in another emulator

Emulators often keep the same battery save in differently wrapped files. On a game's page, under **Saved states**, **Use a save in another emulator** takes your cloud save or a file from your computer and lists every form it can become. **Download** gives you one, and **Use as my cloud save** puts a file's save in Oneirodex for browser play and RetroArch. The original is never changed, and a cloud save that is replaced stays in the history.

| System | Reads | Gives |
|---|---|---|
| Nintendo 64 | `.srm`, `.eep`, `.sra`, `.fla`, `.mpk` | The one file RetroArch uses, or the separate files, also in flash cartridge byte order |
| Nintendo DS | `.sav`, `.dsv` | `.sav` without DeSmuME's footer. DeSmuME reads it through its own import menu |
| Game Boy Advance | `.sav`, `.srm` | `.sav` by save size, or the joined `.srm` of RetroArch's VBA cores |
| Game Boy and Color | `.sav`, `.srm` | Either one. A clock kept inside the save is left out |
| PlayStation | `.srm`, `.mcr`, `.mcd`, `.gme`, `.vgs`, `.vmp`, `.mcs` | A plain memory card. A single `.mcs` save lands on a new card |

A file with an unknown size or marker is refused instead of guessed at. If RetroArch compressed the save, turn off SaveRAM Compression first. Saved states cannot be converted.

## For admins

- The address follows the emulator save-sync switch. With save sync off, devices are refused.
- Files are kept in `<library>/retroarch`, or in `RETROARCH_SYNC_DIR`. Include it in your backups. They are stored as they arrive, and are not encrypted by `ENCRYPT_EMULATOR_SAVES`; the battery saves shared with browser play are.
- The last five versions of each file are kept. All of them count toward `EMULATOR_SAVES_USER_QUOTA_MB`, and one file can be up to `RETROARCH_SYNC_MAX_MB` (64 by default).
- A reverse proxy must pass the methods `PUT`, `DELETE`, `MKCOL`, `MOVE` and `OPTIONS` and the `Authorization` header for `/api/retroarch/`.
