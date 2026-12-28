# GOG installer copies

> **Doc status:** Active

GOG sells games without copy protection and lets you download their installers. Oneirodex can fetch the ones you bought and keep them on your own disk. It is off by default.

## Turn it on

1. Mount a folder with room for the installers, writable:

   ```yaml
       volumes:
         - /path/to/gog:/gog-copies
       environment:
         ENABLE_GOG_COPIES: "true"
   ```

2. Restart, then connect and sync your GOG account under **More → Ownership**. The GOG sign-in is unofficial and can break when GOG changes something.
3. Open **Stores** in the admin menu. Under **GOG installer copies**, pick a title, a system and a language, and **Keep a copy**.

## What it does

- Only admins see it, and each is offered the titles of their own GOG account. Add-ons you own come along. Manuals, music and other extras are a choice.
- One file is fetched at a time. After a lost connection or a restart it goes on where it stopped.
- Every file is compared with the checksum GOG publishes before it gets its name; one that does not match is thrown away. GOG has no checksum for some extras, and the page says how many files could not be checked.
- `checksums.md5` beside the files lets you check them yourself later with `md5sum -c checksums.md5`.
- It stops before the disk has less than 2 GB left.
- Once a day it asks GOG for the version of each finished copy. A newer one is announced and fetched only when you ask, and the old files stay.
- Taking a copy off the list never deletes finished files.

Each title gets a folder named after it, so the folder can also be added as a library. Keep the copies for your household: GOG's terms do not allow sharing them further.

No other store is supported, and none with copy protection will be.
