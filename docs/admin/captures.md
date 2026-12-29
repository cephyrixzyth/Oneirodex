# Screenshots and clips

> **Doc status:** Active

Oneirodex can show a folder of screenshots and clips, sorted by game. Mount it into the container. Read-only is enough to show what is there:

```yaml
    volumes:
      - /path/to/captures:/captures:ro
```

Set `CAPTURES_DIR` if you mount it somewhere else. The folder is looked through every ten minutes, and **System → Server → Screenshots and clips** has **Look through it now**. Files already in the folder are never changed, moved or deleted.

To let members keep the clips they record in the browser player, mount it without `:ro`. A kept clip goes into the member's own folder, and only that member sees it until they share it. With a read-only folder, **Clip** still works and offers **Save to this device** only.

## Who sees what

| Where the file is | Who sees it |
|---|---|
| In a folder named like a member's sign-in name | That member, until they share it |
| In a folder named `shared` | Everyone who can see the game |
| Anywhere else | Admins, until one shares it |

A household usually gives each computer its own member folder and lets Steam, the graphics driver or a sync tool copy into it.

## How a game is found

1. Steam's own screenshot folders carry the game's number.
2. The file name or its folder is the title of a game in the library.
3. The file was made while its owner was playing something.

A title that fits more than one game is left without one. **Change the game** in the viewer sets it by hand, and that choice is kept.

Dates in file names are read on the server's clock, so set `TZ` for the container.

## Files

PNG, JPEG, WebP and GIF pictures, and MP4, MOV, WebM and MKV clips. Not every browser plays every MOV or MKV; **Save a copy** always works. If the folder is empty or not mounted, what Oneirodex knows is kept until it is back.
