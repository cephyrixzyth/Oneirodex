import { useState } from 'react'
import { Button, copyText } from '@oneirodex/ui'
import { tagCodeHref, tapAddress } from '../../api/copies'
import { showToast } from '../../utils/toast'
import { PageStatus } from '../PageStatus'
import './copies.css'

interface TagWriter {
  write(message: { records: { recordType: string; data: string }[] }): Promise<void>
}

/** Chrome on Android can write tags, on a secure address. */
const tagWriter = () => (window as unknown as { NDEFReader?: new () => TagWriter }).NDEFReader

/** A printed code or an NFC tag for the box: scan or tap it, and the game opens. */
export function TapToPlay({
  gameUuid,
  gameName,
  canStart,
}: {
  gameUuid: string
  gameName: string
  canStart: boolean
}) {
  const [start, setStart] = useState(canStart)
  const [writing, setWriting] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const Writer = tagWriter()
  const address = tapAddress(gameUuid, start)

  async function writeTag() {
    if (!Writer) return
    setWriting(true)
    setError(null)
    try {
      await new Writer().write({ records: [{ recordType: 'url', data: address }] })
      showToast('Tag written', 'success')
    } catch {
      setError(new Error('The tag could not be written. Hold it still against the phone.'))
    } finally {
      setWriting(false)
    }
  }

  return (
    <details className="od-tap">
      <summary>Tap or scan to play</summary>
      <div className="od-tap__body">
        <img
          src={tagCodeHref(gameUuid, start)}
          alt={`Code that opens ${gameName || 'this game'}`}
          width={148}
          height={148}
        />
        <div>
          <p>
            Print this code, or put its address on an NFC tag, and stick it on the box or a card. A
            phone or tablet that scans it opens the game here. Whoever scans it still has to be
            signed in.
          </p>
          {canStart ? (
            <label className="od-copy-check">
              <input
                type="checkbox"
                checked={start}
                onChange={(event) => setStart(event.target.checked)}
              />
              Start the game at once, instead of opening its page
            </label>
          ) : null}
          <div className="od-thing-actions">
            {Writer ? (
              <Button
                type="button"
                variant="primary"
                disabled={writing}
                onClick={() => void writeTag()}
              >
                {writing ? 'Hold a tag to the phone…' : 'Write to a tag'}
              </Button>
            ) : null}
            <Button
              type="button"
              onClick={() =>
                void copyText(address).then((done) =>
                  showToast(done ? 'Address copied' : address, done ? 'success' : 'info'),
                )
              }
            >
              Copy the address
            </Button>
            <a
              className="od-cbtn"
              href={tagCodeHref(gameUuid, start)}
              download={`${gameName || 'game'}-code.svg`}
            >
              Save the code
            </a>
          </div>
          {Writer ? null : (
            <p className="od-details-page__muted">
              To write a tag, open this page in Chrome on an Android phone over https, or paste the
              address into a tag app.
            </p>
          )}
          <PageStatus inline error={error} />
        </div>
      </div>
    </details>
  )
}
