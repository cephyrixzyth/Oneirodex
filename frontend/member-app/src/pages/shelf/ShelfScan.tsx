import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@oneirodex/ui'
import { searchGames } from '../../api/collections'
import {
  addCopy,
  findBarcode,
  removeCopy,
  type BarcodeAnswer,
  type CopyFields,
  type GameCopy,
} from '../../api/copies'
import { readPhoto } from '../../components/copies/barcodeReader'
import { CameraScanner } from '../../components/copies/CameraScanner'
import { PageStatus } from '../../components/PageStatus'
import { OptionSelect } from '../../components/ThingFields'
import { COMPLETENESS, CONDITIONS } from '../../components/thingLabels'
import { showToast } from '../../utils/toast'

interface Found {
  uuid: string
  name: string
}

/** What is the same for a whole pile of boxes. */
type Pile = Pick<CopyFields, 'condition' | 'completeness' | 'location'>

function Answer({
  answer,
  busy,
  onAdd,
  onSkip,
}: {
  answer: BarcodeAnswer
  busy: boolean
  onAdd: (game: CopyFields) => void
  onSkip: () => void
}) {
  const [title, setTitle] = useState(answer.title ?? '')
  const [system, setSystem] = useState(answer.system ?? '')
  const [found, setFound] = useState<Found[] | null>(null)
  const [error, setError] = useState<unknown>(null)

  async function search(event: FormEvent) {
    event.preventDefault()
    setError(null)
    try {
      setFound(await searchGames(title, { limit: 8 }))
    } catch (err) {
      setError(err)
    }
  }

  return (
    <div className="od-myshelf__card">
      {answer.mine ? (
        <p role="note">
          You have {answer.mine === 1 ? 'a copy' : `${answer.mine} copies`} with this barcode
          already.
        </p>
      ) : null}
      {answer.game ? (
        <>
          <p>
            <strong>{answer.game.name}</strong>
            {answer.system ? `, ${answer.system}` : ''}
          </p>
          <div className="od-thing-actions">
            <Button
              type="button"
              variant="primary"
              autoFocus
              disabled={busy}
              onClick={() => onAdd({ game_uuid: answer.game?.uuid })}
            >
              Add this game
            </Button>
            <Button type="button" disabled={busy} onClick={onSkip}>
              Skip
            </Button>
          </div>
        </>
      ) : (
        <form onSubmit={(event) => void search(event)}>
          <p>
            {answer.title
              ? answer.source === 'upcitemdb'
                ? 'The public barcode list calls it this. Check the name, then find it in the library.'
                : 'Somebody here gave it this name.'
              : 'Nobody here has scanned this one before. Say what it is once, and it is known from then on.'}
          </p>
          <div className="od-thing-form">
            <label>
              Game
              <input
                type="text"
                required
                autoFocus
                maxLength={255}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <label>
              System
              <input
                type="text"
                maxLength={80}
                value={system}
                onChange={(event) => setSystem(event.target.value)}
              />
            </label>
          </div>
          <div className="od-thing-actions od-scan__actions">
            <Button type="submit" variant="primary" disabled={busy}>
              Find it in the library
            </Button>
            <Button
              type="button"
              disabled={busy || !title.trim()}
              onClick={() => onAdd({ title, system })}
            >
              Add without a library game
            </Button>
            <Button type="button" disabled={busy} onClick={onSkip}>
              Skip
            </Button>
          </div>
          <PageStatus inline error={error} />
          {found?.length ? (
            <ul className="od-scan__found" aria-label="Games in the library">
              {found.map((game) => (
                <li key={game.uuid}>
                  <Button
                    type="button"
                    disabled={busy}
                    onClick={() => onAdd({ game_uuid: game.uuid })}
                  >
                    {game.name}
                  </Button>
                </li>
              ))}
            </ul>
          ) : found ? (
            <p>The library has no game by that name.</p>
          ) : null}
        </form>
      )}
    </div>
  )
}

/** Boxes one after another: scan, agree, next. */
export function ShelfScan({ reload }: { reload: () => unknown }) {
  const [code, setCode] = useState('')
  const [camera, setCamera] = useState(false)
  const [answer, setAnswer] = useState<BarcodeAnswer | null>(null)
  const [pile, setPile] = useState<Pile>({ completeness: 'cib' })
  const [added, setAdded] = useState<GameCopy[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const field = useRef<HTMLInputElement>(null)

  async function run(work: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const look = (value: string) =>
    run(async () => {
      setCamera(false)
      setAnswer(null)
      setCode(value)
      setAnswer(await findBarcode(value))
    })

  const photo = (file: File | undefined) =>
    run(async () => {
      if (!file) return
      const read = await readPhoto(file)
      if (!read) {
        throw new Error(
          'No barcode could be read in that photo. Take it from closer, with the whole code in it.',
        )
      }
      await look(read)
    })

  function next() {
    setAnswer(null)
    setCode('')
    field.current?.focus()
  }

  const add = (game: CopyFields) =>
    run(async () => {
      const copy = await addCopy({ kind: 'physical', ...pile, ...game, barcode: answer?.code })
      setAdded((rows) => [copy, ...rows])
      next()
      showToast(`${copy.title} added`, 'success')
      void reload()
    })

  const undo = (copy: GameCopy) =>
    run(async () => {
      await removeCopy(copy.id)
      setAdded((rows) => rows.filter((row) => row.id !== copy.id))
      void reload()
    })

  return (
    <section className="od-scan">
      <form
        className="od-scan__bar"
        onSubmit={(event) => {
          event.preventDefault()
          void look(code)
        }}
      >
        <label>
          Barcode
          <input
            ref={field}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            required
            maxLength={20}
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        </label>
        <Button type="submit" variant="primary" disabled={busy}>
          Look it up
        </Button>
        {navigator.mediaDevices ? (
          <Button type="button" disabled={busy || camera} onClick={() => setCamera(true)}>
            Use the camera
          </Button>
        ) : null}
        <label className="od-cbtn od-copy-file">
          Take a photo
          <input
            type="file"
            accept="image/*"
            capture="environment"
            disabled={busy}
            onChange={(event) => {
              void photo(event.target.files?.[0])
              event.target.value = ''
            }}
          />
        </label>
      </form>
      <p className="od-myshelf__quiet">
        A scanner on a cable or Bluetooth works too: click the field and scan.
        {navigator.mediaDevices
          ? ''
          : ' The live camera needs this server’s https address; a photo works without.'}
      </p>
      {camera ? (
        <CameraScanner onCode={(value) => void look(value)} onClose={() => setCamera(false)} />
      ) : null}
      <PageStatus inline loading={busy && !answer} loadingMessage="Looking…" error={error} />
      {answer ? (
        <Answer
          key={answer.code}
          answer={answer}
          busy={busy}
          onAdd={(game) => void add(game)}
          onSkip={next}
        />
      ) : null}
      <fieldset className="od-scan__pile">
        <legend>The same for every box you scan now</legend>
        <div className="od-thing-form">
          <OptionSelect
            label="In the box"
            value={pile.completeness ?? ''}
            options={COMPLETENESS}
            onChange={(value) => setPile({ ...pile, completeness: value || null })}
          />
          <OptionSelect
            label="Condition"
            value={pile.condition ?? ''}
            options={CONDITIONS}
            onChange={(value) => setPile({ ...pile, condition: value || null })}
          />
          <label>
            Where it lives
            <input
              type="text"
              maxLength={120}
              value={pile.location ?? ''}
              onChange={(event) => setPile({ ...pile, location: event.target.value })}
            />
          </label>
        </div>
      </fieldset>
      {added.length ? (
        <>
          <h2 className="od-myshelf__heading">Added just now ({added.length})</h2>
          <ul className="od-thing-list">
            {added.map((copy) => (
              <li key={copy.id} className="od-thing-row">
                <span>
                  {copy.game_uuid ? (
                    <Link to={`/game_details/${encodeURIComponent(copy.game_uuid)}#copies`}>
                      {copy.title}
                    </Link>
                  ) : (
                    [copy.title, copy.system].filter(Boolean).join(', ')
                  )}
                </span>
                <Button type="button" size="sm" disabled={busy} onClick={() => void undo(copy)}>
                  Undo
                </Button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  )
}
