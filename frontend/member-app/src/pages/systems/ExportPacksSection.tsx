import { useState } from 'react'
import { Button } from '@oneirodex/ui'

/** The library as files other programs read. */
export function ExportPacksSection() {
  const [open, setOpen] = useState(false)
  return (
    <section className="od-systems-exports" aria-labelledby="od-systems-exports-title">
      <h2 id="od-systems-exports-title" className="od-systems-group__title">
        Export packs
      </h2>
      {/* Buttons lead, prose follows. In a narrow column the two downloads are
          the only actionable part; the paragraph explaining what the files are
          is small print you read once.

          Pills, not boxes — same call as Open path on Game details. These are
          optional exports for other frontends, and a boxed button reads with
          the same weight as the console tiles below it, which are the reason
          anyone is on this page. A pill says "secondary, take it or leave it"
          without shrinking the target. */}
      <div className="od-systems-exports__actions">
        <a className="od-btn od-btn--sm od-btn--pill" href="/api/export/esde">
          ES-DE gamelist.xml
        </a>
        <a className="od-btn od-btn--sm od-btn--pill" href="/api/export/pegasus?platform=Library">
          Pegasus metadata
        </a>
        <a className="od-btn od-btn--sm od-btn--pill" href="/api/export/csv">
          Spreadsheet
        </a>
        <Button type="button" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          RetroArch playlists
        </Button>
      </div>
      {open ? (
        <form action="/api/export/retroarch" className="od-systems-exports__folder">
          <label>
            Folder with the games on that device
            <input type="text" name="folder" defaultValue="/storage/roms" maxLength={300} />
          </label>
          <Button type="submit" size="sm">
            Download playlists
          </Button>
        </form>
      ) : null}
      <p className="od-systems-exports__lede">
        Optional downloads for other frontends — not required to browse here. <strong>ES-DE</strong>{' '}
        gets a <code>gamelist.xml</code> (EmulationStation Desktop Edition style list).{' '}
        <strong>Pegasus</strong> gets a metadata pack for its frontend. File paths stay portable
        under your library roots so home/NAS mounts are not leaked. The <strong>spreadsheet</strong>{' '}
        lists every game with your hours, status and rating. <strong>RetroArch</strong> gets one
        playlist a system, for a device that keeps the games in one folder a system, as handheld
        sync does.
      </p>
    </section>
  )
}
