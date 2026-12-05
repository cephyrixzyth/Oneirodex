import { useState } from 'react'
import { Button, PageStatus } from '@oneirodex/ui'
import { ArtworkPicker } from '../../components/ArtworkPicker'

export function ArtStudioSourceTools({
  title,
  busy,
  referenceUrl,
  setReferenceUrl,
  regenerateGenerated,
  rebrandStatus,
}: {
  title: string
  busy: boolean
  referenceUrl: string
  setReferenceUrl: (url: string) => void
  regenerateGenerated: () => Promise<void>
  rebrandStatus: string
}) {
  const [referenceOpen, setReferenceOpen] = useState(false)
  return (
    <section className="od-art-studio__source-tools" aria-label="Artwork sources and maintenance">
      <div className="od-admin-actions-row">
        <Button
          type="button"
          aria-expanded={referenceOpen}
          onClick={() => setReferenceOpen((open) => !open)}
        >
          Find game artwork
        </Button>
        {referenceUrl ? (
          <Button type="button" onClick={() => setReferenceUrl('')}>
            Remove background
          </Button>
        ) : null}
        <Button type="button" disabled={busy} onClick={() => void regenerateGenerated()}>
          Rebrand generated artwork
        </Button>
      </div>
      {referenceOpen ? (
        <ArtworkPicker
          gameName={title}
          compact
          onReference={(url) => {
            setReferenceUrl(url)
            setReferenceOpen(false)
          }}
        />
      ) : null}
      {referenceUrl ? <p className="od-admin-lede">Provider background selected.</p> : null}
      {rebrandStatus ? <PageStatus announcement="status">{rebrandStatus}</PageStatus> : null}
    </section>
  )
}
