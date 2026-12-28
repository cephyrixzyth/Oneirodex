import { useState } from 'react'
import { Button } from '@oneirodex/ui'
import {
  convertSave,
  convertibleEndings,
  saveFormHref,
  keepConvertedSave,
  type ConvertedSave,
} from '../api/saves'
import { showToast } from '../utils/toast'
import './SavedStatesPanel.css'

/**
 * Game details: turn a battery save into the file another emulator reads.
 * Renders nothing for systems whose saves have no known other forms.
 */
export function SaveConvertPanel({
  gameUuid,
  platform,
  onChanged,
}: {
  gameUuid: string
  platform: string | undefined
  /** Called after the cloud save was replaced. */
  onChanged?: () => void
}) {
  const endings = convertibleEndings(platform)
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState<ConvertedSave | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (!endings) return null

  async function look(source: File | null) {
    setBusy(true)
    setError('')
    setResult(null)
    setFile(source)
    try {
      setResult(await convertSave(gameUuid, source))
    } catch (err) {
      setError((err as Error)?.message || 'That file could not be read.')
    } finally {
      setBusy(false)
    }
  }

  async function keep(formId: string) {
    setBusy(true)
    try {
      await keepConvertedSave(gameUuid, file, formId)
      showToast('This is your cloud save now. The one it replaced is kept.', 'success')
      setResult(null)
      onChanged?.()
    } catch (err) {
      showToast((err as Error)?.message || 'That did not work. Try again.', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      className="od-details-page__section"
      id="save-convert"
      aria-labelledby="save-convert-head"
    >
      <h3 id="save-convert-head" className="od-saved-states__subhead">
        Use a save in another emulator
      </h3>
      <p className="od-saved-states__lede">
        Changes a battery save into the file another emulator reads. The original is never touched.
        Saved states only work in the emulator that made them.
      </p>
      <div className="od-saved-states__actions od-saved-states__actions--wrap od-save-convert__pick">
        <Button type="button" size="sm" disabled={busy} onClick={() => look(null)}>
          Convert my cloud save
        </Button>
        <label className="od-save-convert__file">
          <span>Or a file</span>
          <input
            type="file"
            accept={endings.join(',')}
            disabled={busy}
            onChange={(event) => {
              const picked = event.target.files?.[0]
              event.target.value = ''
              if (picked) look(picked)
            }}
          />
        </label>
      </div>
      <div aria-live="polite">
        {error ? <p className="od-saved-states__lede">{error}</p> : null}
        {result ? (
          <>
            <p>
              {file ? `${file.name}: ` : 'Cloud save: '}
              {result.found}
            </p>
            <ul className="od-saved-states__list">
              {result.forms.map((form) => (
                <li key={form.id} className="od-saved-states__row">
                  <span className="od-saved-states__meta">
                    <strong className="od-saved-states__name">{form.label}</strong>
                    <span className="od-saved-states__when">{form.filename}</span>
                  </span>
                  <span className="od-saved-states__actions od-saved-states__actions--wrap">
                    {form.native && file ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        aria-label={`Use as my cloud save: ${form.label}`}
                        onClick={() => keep(form.id)}
                      >
                        Use as my cloud save
                      </Button>
                    ) : null}
                    <a
                      className="od-btn od-btn--sm od-btn--primary"
                      href={saveFormHref(form)}
                      download={form.filename}
                      aria-label={`Download for ${form.label}`}
                    >
                      Download
                    </a>
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </section>
  )
}
