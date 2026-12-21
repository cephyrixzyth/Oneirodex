# Noctiflux file processing

> **Doc status:** Active

Noctiflux is a separate, self-hosted file-processing server (blueprints of steps, workers, a signed API). Oneirodex can hand it work that is slow or needs extra tools, then takes the result back into the library only after checking it:

| Recipe | Works on | Result |
| --- | --- | --- |
| Compress disc to CHD | `.cue`, `.gdi`, `.toc`, `.iso` (not GameCube, Wii, Xbox, Xbox 360, PS3, Wii U) | `.chd` (PS2 and PSP ISOs as DVD) |
| Compress GameCube/Wii disc to RVZ | `.iso`, `.gcm`, `.wbfs` on GameCube and Wii | `.rvz` |
| Repack archive as zip | `.7z`, `.rar` | `.zip` |
| Unpack download into library | a finished qBittorrent download | its files, unpacked into a library folder |

Admin page: **Connections → Downloads → Noctiflux** (`/admin/noctiflux`).

## Set up

1. In Noctiflux, turn the API on (API settings) and copy its token.
2. In Oneirodex, fill in the Noctiflux URL and token, tick **Use Noctiflux** and save.
3. If Noctiflux sees your folders under other paths, add a **path map**, one `this server=>Noctiflux` pair per line (for example `/storage/roms=>/media/roms`). Files outside the mapped folders are refused.
4. Choose what happens to originals after a verified swap: **Moved to a folder outside the libraries** (choose the folder) or **Deleted**.
5. **Download the Noctiflux plugin** and copy its `plugin/oneirodex` folder into the element plugin folder on the Noctiflux server and every worker (the folder named by `NOCTIFLUX_ELEMENT_PLUGINS`), then restart them. Import `docker-mods/oneirodex-tools.sh` as a Docker Mod to install `chdman` and `7z`, and `docker-mods/oneirodex-dolphin.sh` for `dolphin-tool` if you want RVZ. Enable them after importing. The first job waits while they download (about 65 MB and 180 MB).
6. **Test connection**, then **Add starter blueprints to Noctiflux**. That imports one blueprint per recipe and fills in their ids. You can point a recipe at your own blueprint id instead.

### Reaching Noctiflux

Noctiflux only answers requests addressed to `localhost` or `127.0.0.1` on its own port, and refuses anything else with HTTP 403. When it runs in another container or on another machine, put a proxy beside it that forwards only the signed API and rewrites the `Host` header, and use the proxy's address as the Noctiflux URL. With nginx:

```nginx
server {
  listen 80;
  location /api/ {
    proxy_pass http://noctiflux:8787;
    proxy_set_header Host 127.0.0.1:8787;
  }
}
```

### Folder access

Both servers need **read-write** access to the library folders: Noctiflux writes the new file beside the original and Oneirodex renames it and moves the original away. The Unraid template and the Compose files mount games read-only by default, so change that mount to read-write first. The originals folder must be writable by Oneirodex too.

## Use

- **A game:** on the game page or tile menu, admins get **Send to Noctiflux** with the recipes that apply to that game right now. A multi-disc game sends each disc; tracks covered by a `.cue`/`.gdi` are not sent on their own.
- **A finished download:** **List finished downloads** on the Noctiflux panel, choose a library, **Send to Noctiflux**. The download stays where it is so it keeps seeding; the files are unpacked into a new folder in the library, which is then scanned.
- Oneirodex checks Noctiflux every minute (or **Check jobs now**). The jobs table shows each file, its status and size before and after, with **Cancel** and **Send again**.

## What Oneirodex checks before changing the library

- The result must sit beside the original with the expected name and start with the right file signature (CHD, RVZ or zip). A half-written file has a `.oneirodex-part` name no scan picks up.
- If someone played the game in the last ten minutes, the swap waits (status *Waiting to swap*).
- `.m3u` playlists that named the old file are rewritten, and the game's launch path moves to the new file.
- Originals are moved or deleted only after the new file is in place. Match, hashes, favourites and play history stay with the game.
- With **Remove finished jobs from the Noctiflux queue** on, Oneirodex removes its finished files from Noctiflux's list.

## API

All admin-only: `GET`/`PUT /api/admin/noctiflux` (settings, jobs, totals; the token is only reported as set), `POST /api/admin/noctiflux/{test|install|poll}`, `GET /api/admin/noctiflux/plugin.zip`, `GET /api/admin/noctiflux/jobs`, `POST /api/admin/noctiflux/jobs/{uuid}/{cancel|retry}`, `GET`/`POST /api/admin/noctiflux/games/{uuid}` (`{"recipe"}`), `GET`/`POST /api/admin/noctiflux/downloads` (`{"content_path","library_uuid","name"}`).

The token is stored encrypted, so saving it needs the store credential key ring (see [settings-modules.md](settings-modules.md)).

Related: [settings-modules.md](settings-modules.md#storage--hardlinks) · [libraries-and-scans.md](libraries-and-scans.md)
