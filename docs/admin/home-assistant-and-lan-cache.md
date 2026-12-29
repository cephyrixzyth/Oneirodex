# Home Assistant and LanCache

Both are set up under **System › Server** and are off until you do.

## Home Assistant

Oneirodex sends its state to the MQTT broker Home Assistant uses, and Home Assistant adds a device called Oneirodex by itself. It needs the MQTT integration with discovery turned on, which is its default.

| Sensor | What it shows |
|---|---|
| Now playing | Who is playing what, or Nobody |
| Players | How many members are playing |
| Library scan | On while a library scan runs |
| Requests waiting | Wishlist requests nobody has answered |
| Games | Games in the library |

Enter the broker's address, port, username and password and save. Saving sends the sensors once, so a wrong address or password is reported right away. The password is stored encrypted with a key derived from `SECRET_KEY`.

Members who do not share their activity are left out. Untick **Include who is playing which game** to send no names at all. Turning the switch off removes the sensors from Home Assistant.

The same broker can turn on a TV or PC from Oneirodex, see [wake-and-media-shelf.md](wake-and-media-shelf.md).

For a dashboard without MQTT, see [dashboard-widgets.md](dashboard-widgets.md).

## LanCache

If a [LanCache](https://lancache.net/) serves your network, Oneirodex can read its access log to show what it saved. Mount LanCache's log folder into the Oneirodex container, read-only:

```yaml
    volumes:
      - /path/to/lancache/logs:/lancache-logs:ro
```

`LANCACHE_LOG_DIR` changes the folder inside the container. The log is read every few minutes, from where it stopped last time.

**System › Server › LAN download cache** then lists, per service, how much came from the cache and how much from the internet. Members see **seen in the download cache** on their Steam titles, on the game page and under **Ownership**. That means somebody downloaded at least part of the game through the cache. It does not promise that all of it is still there.

Only the service, the item, the size and the time are kept. The addresses of the computers in the log are not.
