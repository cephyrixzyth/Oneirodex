# Waking devices, reading the screen, and a shelf in Jellyfin

> **Doc status:** Active

All three are off until you set them up.

## Wake devices

**System › Server › Wake devices** lists what members may turn on. They see the name and a button, never the address. Child accounts see a device only when you tick **Child accounts may turn it on**.

**Wake-on-LAN packet** needs the device's MAC address and your network's broadcast address, such as `192.168.1.255`. Turn on Wake-on-LAN in the device's BIOS and network settings first. With an IP address, Oneirodex also says when it is on.

The packet has to leave on your own network. A container on Docker's default bridge usually cannot send a broadcast there. Use host networking or a network with its own address on the LAN (on Unraid: `br0`), or use the next way.

**Message through Home Assistant** sends a message to the MQTT broker you entered under **Home Assistant**. An automation does the rest, which also covers TVs and smart plugs:

```yaml
automation:
  - alias: Turn on the living room TV for Oneirodex
    triggers:
      - trigger: mqtt
        topic: oneirodex/wake/tv
        payload: "ON"
    actions:
      - action: media_player.turn_on
        target:
          entity_id: media_player.living_room
```

Enter `oneirodex/wake/tv` as the topic and `ON` as the message.

## Translate the screen

**Connections › Plugins & AI › AI assist › Model that can read pictures** takes the name of a vision model in your Ollama. With one, browser players show **Translate**. Empty the field to remove the button. AI Assist has to be on.

Each press sends one picture of the game to your Ollama. A member has one running at a time. Without a graphics card an answer can take a minute or more.

## The library as a shelf in Jellyfin, Emby or Kodi

Oneirodex can write a folder that those programs read as films: one per game, with the cover, the backdrop, the description and a ten-second clip that says where to play it. It does not play games there.

1. Mount an **empty** folder into the container:

   ```yaml
       volumes:
         - /path/to/media-shelf:/media-shelf
   ```

   `MEDIA_SHELF_DIR` changes the folder inside the container.
2. Open **System › Server › Shelf in a media server**, choose the libraries, and press **Write the shelf now**. Tick **Keep the shelf up to date every hour** if you like.
3. Add the same folder to Jellyfin, Emby or Kodi as a film library, and let it read local NFO files.

Everyone who may open that library in the media server sees these titles. Oneirodex's library access and age limits do not reach there. The age rating is written along, so the media server's own parental control can use it.

Oneirodex removes only what it wrote itself. It does not start in a folder that already has other files.
