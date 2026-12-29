import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, copyText, PageStatus } from '@oneirodex/ui'
import { getJson, postJson } from '../../api/adminApi'
import { errorText } from '../../utils/errorText'
import { showToast } from '../../utils/toast'
import { CollapsibleAdminCard } from '../CollapsibleAdminCard'
import {
  COLOUR_FIELDS,
  inkOn,
  isLight,
  readingProblems,
  recipeFromText,
  recipeToText,
  STARTERS,
  type ThemeRecipe,
  type ThemeRoom,
} from './themeRecipe'
import './ThemeEditor.css'

type EditorState = { rooms: ThemeRoom[]; made: Record<string, ThemeRecipe> }

function Preview({ recipe }: { recipe: ThemeRecipe }) {
  return (
    <div
      className="od-theme-preview"
      role="img"
      aria-label="Preview of the theme"
      style={{ background: recipe.background, color: recipe.text }}
    >
      <strong>{recipe.name || 'Untitled theme'}</strong>
      <span style={{ color: recipe.muted }}>Last played yesterday</span>
      <div className="od-theme-preview__panel" style={{ background: recipe.surface }}>
        <span>Continue playing</span>
        <span style={{ color: recipe.muted }}>4 hours so far</span>
        <span style={{ color: recipe.accent }}>See all saves</span>
        <span
          className="od-theme-preview__button"
          style={{ background: recipe.accent, color: inkOn(recipe.accent) }}
        >
          Play
        </span>
      </div>
    </div>
  )
}

function Swatches({ recipe }: { recipe: ThemeRecipe }) {
  return (
    <span className="od-theme-swatches" aria-hidden="true">
      {COLOUR_FIELDS.map(({ key }) => (
        <span key={key} style={{ background: recipe[key] }} />
      ))}
    </span>
  )
}

/** Make a theme from a room and five colours, or from someone's theme text. */
export function ThemeEditor({ onSaved }: { onSaved: () => void }) {
  const [state, setState] = useState<EditorState | null>(null)
  const [draft, setDraft] = useState<ThemeRecipe | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [pasted, setPasted] = useState('')
  const [busy, setBusy] = useState(false)

  const accept = useCallback((body: EditorState) => {
    if (!Array.isArray(body?.rooms) || !body.rooms.length) return
    setState(body)
    setDraft((now) => now ?? { name: '', base: body.rooms[0].slug, ...body.rooms[0].colours })
  }, [])

  useEffect(() => {
    getJson('/api/admin/themes/editor')
      .then((body) => accept(body as EditorState))
      .catch((error) => showToast(errorText(error), 'error'))
  }, [accept])

  const problems = useMemo(() => (draft ? readingProblems(draft) : []), [draft])
  if (!state || !draft) return null

  const room = state.rooms.find((row) => row.slug === draft.base)
  const wrongLight = room && room.light !== isLight(draft.background)
  const change = (patch: Partial<ThemeRecipe>) => setDraft({ ...draft, ...patch })

  function open(recipe: ThemeRecipe, folder: string | null = null) {
    setDraft({ ...recipe })
    setEditing(folder)
  }

  async function save() {
    setBusy(true)
    try {
      const body = await postJson('/api/admin/themes/editor', { ...draft, replace: editing })
      accept(body as EditorState)
      setEditing((body as { folder: string }).folder)
      showToast(`${draft!.name} saved. Members can pick it in Preferences.`, 'success')
      onSaved()
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  async function copy(recipe: ThemeRecipe) {
    const copied = await copyText(recipeToText(recipe))
    showToast(
      copied ? `${recipe.name} copied as text.` : 'Could not copy.',
      copied ? 'success' : 'error',
    )
  }

  function readPasted() {
    const recipe = recipeFromText(pasted)
    if (!recipe) {
      showToast(
        'That is not a theme. Paste the whole line, starting with oneirodex-theme.',
        'error',
      )
      return
    }
    open(recipe)
    setPasted('')
  }

  return (
    <CollapsibleAdminCard title="Theme editor" className="od-theme-editor">
      <p>
        Pick a room and five colors. A saved theme is offered to every member in Preferences, and
        its text can be pasted into another Oneirodex.
      </p>
      <div className="od-theme-editor__work">
        <div className="od-theme-editor__fields">
          <div className="od-field">
            <label htmlFor="theme-name">Name</label>
            <input
              id="theme-name"
              className="od-admin-input"
              type="text"
              maxLength={40}
              autoComplete="off"
              value={draft.name}
              onChange={(event) => change({ name: event.target.value })}
            />
          </div>
          <div className="od-field">
            <label htmlFor="theme-room">Room</label>
            <select
              id="theme-room"
              className="od-admin-input"
              value={draft.base}
              onChange={(event) => {
                const next = state.rooms.find((row) => row.slug === event.target.value)
                if (next) change({ base: next.slug, ...next.colours })
              }}
            >
              {state.rooms.map((row) => (
                <option key={row.slug} value={row.slug}>
                  {row.name} ({row.light ? 'light' : 'dark'})
                </option>
              ))}
            </select>
          </div>
          <fieldset className="od-theme-editor__colours">
            <legend>Colors</legend>
            {COLOUR_FIELDS.map(({ key, label }) => (
              <label key={key}>
                <input
                  type="color"
                  value={draft[key]}
                  onChange={(event) => change({ [key]: event.target.value })}
                />{' '}
                {label}
              </label>
            ))}
          </fieldset>
        </div>
        <Preview recipe={draft} />
      </div>

      <PageStatus announcement="status" className="od-theme-editor__check">
        {wrongLight ? (
          <p>
            {room.name} is a {room.light ? 'light' : 'dark'} room. Choose a{' '}
            {room.light ? 'lighter' : 'darker'} page color, or another room.
          </p>
        ) : null}
        {problems.length ? (
          <ul>
            {problems.map((problem) => (
              <li key={problem.key}>
                {problem.what} is hard to read here ({problem.ratio.toFixed(1)} to 1; 4.5 is the
                least).{' '}
                {problem.fix ? (
                  <Button size="sm" onClick={() => change({ [problem.key]: problem.fix! })}>
                    Use {problem.fix}
                  </Button>
                ) : (
                  'Move the page and panel colors closer together first.'
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p>Every text color is easy to read on this page and its panels.</p>
        )}
      </PageStatus>

      <div className="od-admin-actions-row">
        <Button
          variant="primary"
          disabled={busy || !draft.name.trim() || Boolean(wrongLight)}
          onClick={save}
        >
          {editing ? 'Save changes' : 'Save theme'}
        </Button>
        {editing ? (
          <Button variant="secondary" onClick={() => open({ ...draft, name: '' })}>
            Start a new one from this
          </Button>
        ) : null}
        <Button variant="secondary" disabled={!draft.name.trim()} onClick={() => void copy(draft)}>
          Copy as text
        </Button>
      </div>

      <form
        className="od-theme-editor__paste od-field-row"
        onSubmit={(event) => {
          event.preventDefault()
          readPasted()
        }}
      >
        <div className="od-field">
          <label htmlFor="theme-text">Theme text from someone else</label>
          <input
            id="theme-text"
            className="od-admin-input"
            type="text"
            autoComplete="off"
            value={pasted}
            onChange={(event) => setPasted(event.target.value)}
          />
        </div>
        <Button type="submit" variant="secondary" disabled={!pasted.trim()}>
          Open it
        </Button>
      </form>

      {Object.keys(state.made).length ? (
        <>
          <h3>Made here</h3>
          <ul className="od-theme-gallery">
            {Object.entries(state.made).map(([folder, recipe]) => (
              <li key={folder}>
                <Swatches recipe={recipe} />
                <span>{recipe.name}</span>
                <Button size="sm" variant="secondary" onClick={() => open(recipe, folder)}>
                  Edit
                </Button>
                <Button size="sm" variant="secondary" onClick={() => void copy(recipe)}>
                  Copy as text
                </Button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <h3>Ready palettes</h3>
      <ul className="od-theme-gallery">
        {STARTERS.map((recipe) => (
          <li key={recipe.name}>
            <Swatches recipe={recipe} />
            <span>{recipe.name}</span>
            <Button size="sm" variant="secondary" onClick={() => open(recipe)}>
              Try it
            </Button>
          </li>
        ))}
      </ul>
    </CollapsibleAdminCard>
  )
}
