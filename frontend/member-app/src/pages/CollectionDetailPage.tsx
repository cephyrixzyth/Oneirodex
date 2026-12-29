import { useEffect, useRef, useState } from 'react'
import { confirmAction, showToast, useShellConfig } from '@oneirodex/ui'
import { ContextBar } from '../chrome/ContextBar'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  addCollectionItem,
  deleteCollection,
  fetchCollection,
  removeCollectionItem,
  reorderCollectionItems,
  searchGames,
  updateCollection,
} from '../api/collections'
import { applyPlatformSkin, clearPlatformSkin, sharedPlatform } from '../chrome/platformSkins'
import { PageStatus } from '../components/PageStatus'
import './Collections.css'

function loadErrorMessage(error: any) {
  if (error?.status === 404) {
    return 'That collection does not exist.'
  }
  if (error?.status === 403) {
    return 'This collection is private.'
  }
  return 'Unable to load this collection.'
}

export function CollectionDetailPage() {
  const shellConfig = useShellConfig()
  const useNewChrome = Boolean(shellConfig.enableNewChrome)
  const { collectionUuid } = useParams()
  const navigate = useNavigate()
  const [collection, setCollection] = useState<any>(null)
  const [error, setError] = useState<any>(null)
  const [retryCount, setRetryCount] = useState(0)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<any[]>([])
  const [searching, setSearching] = useState(false)
  const [addingUuid, setAddingUuid] = useState<any>(null)
  const [addError, setAddError] = useState<any>(null)
  const [removingUuid, setRemovingUuid] = useState<any>(null)
  const [deleting, setDeleting] = useState(false)
  const [editName, setEditName] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editIsPublic, setEditIsPublic] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<any>(null)
  const [reordering, setReordering] = useState(false)
  const searchSeq = useRef(0)

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    setError(null)
    setCollection(null)

    fetchCollection(collectionUuid, { signal: controller.signal })
      .then((data) => {
        if (active) {
          setCollection(data)
          setEditName(data.name || '')
          setEditDescription(data.description || '')
          setEditIsPublic(Boolean(data.is_public))
        }
      })
      .catch((requestError: any) => {
        if (active && requestError.name !== 'AbortError') {
          setError(requestError)
        }
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [collectionUuid, retryCount])

  useEffect(() => {
    const platform = sharedPlatform(collection?.items || [])
    if (platform) {
      applyPlatformSkin(platform)
    } else {
      clearPlatformSkin()
    }
    return () => {
      clearPlatformSkin()
    }
  }, [collection])

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      setResults([])
      setSearching(false)
      return undefined
    }

    const controller = new AbortController()
    const seq = ++searchSeq.current
    const timer = window.setTimeout(() => {
      setSearching(true)
      searchGames(trimmed, { signal: controller.signal })
        .then((rows) => {
          if (seq === searchSeq.current) {
            setResults(rows)
          }
        })
        .catch((searchError: any) => {
          if (searchError.name !== 'AbortError' && seq === searchSeq.current) {
            setResults([])
            setAddError(searchError)
          }
        })
        .finally(() => {
          if (seq === searchSeq.current) {
            setSearching(false)
          }
        })
    }, 250)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  async function handleSave(event: any) {
    event.preventDefault()
    if (!collection?.can_edit || collection.is_system || saving) {
      return
    }
    const trimmedName = editName.trim()
    if (!trimmedName) {
      setSaveError(new Error('Name is required.'))
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      const updated = await updateCollection(collectionUuid, {
        name: trimmedName,
        description: editDescription.trim(),
        isPublic: editIsPublic,
      })
      setCollection(updated)
      setEditName(updated.name || '')
      setEditDescription(updated.description || '')
      setEditIsPublic(Boolean(updated.is_public))
    } catch (submitError: any) {
      setSaveError(submitError)
    } finally {
      setSaving(false)
    }
  }

  async function handleAdd(game: any) {
    if (!game?.uuid || addingUuid || !collection?.can_edit) {
      return
    }
    setAddingUuid(game.uuid)
    setAddError(null)
    try {
      const item = await addCollectionItem(collectionUuid, game.uuid)
      setCollection((current: any) => {
        if (!current) {
          return current
        }
        const items = current.items || []
        if (items.some((row: any) => row.game_uuid === item.game_uuid || row.id === item.id)) {
          return current
        }
        return {
          ...current,
          items: [...items, item],
          item_count: (current.item_count || items.length) + 1,
        }
      })
      setQuery('')
      setResults([])
    } catch (submitError: any) {
      setAddError(submitError)
    } finally {
      setAddingUuid(null)
    }
  }

  async function handleRemove(gameUuid: any) {
    if (!gameUuid || removingUuid || !collection?.can_edit) {
      return
    }
    setRemovingUuid(gameUuid)
    try {
      await removeCollectionItem(collectionUuid, gameUuid)
      setCollection((current: any) => {
        if (!current) {
          return current
        }
        const items = (current.items || []).filter((row: any) => row.game_uuid !== gameUuid)
        return {
          ...current,
          items,
          item_count: items.length,
        }
      })
    } catch (removeError: any) {
      showToast(removeError.message || 'Unable to remove that game.', 'error')
    } finally {
      setRemovingUuid(null)
    }
  }

  async function handleMove(index: any, direction: any) {
    if (!collection?.can_edit || reordering) {
      return
    }
    const items = collection.items || []
    const target = index + direction
    if (target < 0 || target >= items.length) {
      return
    }
    const next = [...items]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    const gameUuids = next.map((item) => item.game_uuid)
    setReordering(true)
    try {
      const updated = await reorderCollectionItems(collectionUuid, gameUuids)
      setCollection(updated)
    } catch (reorderError: any) {
      showToast(reorderError.message || 'Unable to reorder games.', 'error')
    } finally {
      setReordering(false)
    }
  }

  async function handleDeleteCollection() {
    if (!collection?.can_edit || collection.is_system || deleting) {
      return
    }
    const confirmed = await confirmAction({
      title: `Delete “${collection.name}”?`,
      body: 'The games stay in your catalog — only the collection goes.',
      confirmLabel: 'Delete collection',
      cancelLabel: 'Keep it',
    })
    if (!confirmed) {
      return
    }
    setDeleting(true)
    try {
      await deleteCollection(collectionUuid)
      navigate('/collections')
    } catch (deleteError: any) {
      showToast(deleteError.message || 'Unable to delete that collection.', 'error')
      setDeleting(false)
    }
  }

  const items = collection?.items || []
  const existingUuids = new Set(items.map((item: any) => item.game_uuid))
  const canEditMeta = Boolean(collection?.can_edit && !collection.is_system)

  return (
    <>
      {/* The heading here is the collection's *name*, not the page's. The v2
          retirement rule matches `.od-page-header > h1`, so under the new
          chrome this page was rendering with nothing at all to say which
          collection you were looking at. It moves to bar two's summary. */}
      {useNewChrome ? (
        <ContextBar
          summary={collection?.name || 'Collection'}
          actions={
            canEditMeta ? (
              <button
                type="button"
                className="od-cbtn"
                disabled={deleting}
                onClick={handleDeleteCollection}
              >
                {deleting ? 'Deleting…' : 'Delete collection'}
              </button>
            ) : null
          }
        />
      ) : null}
      <div className="od-more-page od-collection">
        <p className="od-collection__crumb">
          <Link to="/collections">← Collections</Link>
        </p>
        {useNewChrome ? null : (
          <>
            <div className="od-page-header od-collection__header">
              <h1>{collection?.name || 'Collection'}</h1>
              {canEditMeta ? (
                <button
                  type="button"
                  className="od-collections__delete"
                  disabled={deleting}
                  onClick={handleDeleteCollection}
                >
                  {deleting ? 'Deleting…' : 'Delete collection'}
                </button>
              ) : null}
            </div>
          </>
        )}
        {collection?.description && !canEditMeta ? (
          <p className="od-more-page__lede">{collection.description}</p>
        ) : null}

        {canEditMeta ? (
          <form className="od-collections__form" onSubmit={handleSave}>
            <label className="od-collections__field">
              Name
              <input
                type="text"
                maxLength={120}
                required
                value={editName}
                onChange={(event) => setEditName(event.target.value)}
              />
            </label>
            <label className="od-collections__field">
              Description
              <input
                type="text"
                maxLength={4000}
                value={editDescription}
                onChange={(event) => setEditDescription(event.target.value)}
              />
            </label>
            <label className="od-collections__check">
              <input
                type="checkbox"
                checked={editIsPublic}
                onChange={(event) => setEditIsPublic(event.target.checked)}
              />
              Public
            </label>
            <button type="submit" className="od-cbtn od-cbtn--primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
            {saveError ? (
              <PageStatus
                error={saveError}
                errorMessage={saveError.message || 'Unable to save changes.'}
                className="od-collections__error"
              />
            ) : null}
          </form>
        ) : null}

        <PageStatus
          loading={!error && !collection}
          error={error}
          errorMessage={error ? loadErrorMessage(error) : null}
          loadingMessage="Loading collection…"
          onRetry={() => setRetryCount((n) => n + 1)}
        />

        {!error && collection && items.length === 0 ? (
          <p>No games in this collection yet. Search below to add one.</p>
        ) : null}

        {!error && items.length > 0 ? (
          <ul className="od-collection__items">
            {items.map((item: any, index: any) => (
              <li key={item.id} className="od-collection__item">
                <a href={`/game_details/${item.game_uuid}`}>
                  <strong>{item.game_name || item.game_uuid}</strong>
                  <span className="od-collections__meta">Open game</span>
                </a>
                {collection.can_edit ? (
                  <div className="od-collection__item-actions">
                    <button
                      type="button"
                      className="od-collections__reorder"
                      disabled={reordering || index === 0}
                      onClick={() => handleMove(index, -1)}
                      aria-label={`Move ${item.game_name || item.game_uuid} up`}
                    >
                      Up
                    </button>
                    <button
                      type="button"
                      className="od-collections__reorder"
                      disabled={reordering || index === items.length - 1}
                      onClick={() => handleMove(index, 1)}
                      aria-label={`Move ${item.game_name || item.game_uuid} down`}
                    >
                      Down
                    </button>
                    <button
                      type="button"
                      className="od-collections__remove"
                      disabled={removingUuid === item.game_uuid}
                      onClick={() => handleRemove(item.game_uuid)}
                    >
                      {removingUuid === item.game_uuid ? 'Removing…' : 'Remove'}
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}

        {!error && collection?.can_edit ? (
          <details className="od-collection__add" open>
            <summary>Add a game</summary>
            <p>Search the library by title, then pick a result to add.</p>
            <label className="od-collections__field">
              Search games
              <input
                type="search"
                value={query}
                placeholder="Start typing a title…"
                onChange={(event) => {
                  setAddError(null)
                  setQuery(event.target.value)
                }}
              />
            </label>
            {searching ? <p className="od-collections__meta">Searching…</p> : null}
            {!searching && query.trim().length >= 2 && results.length === 0 ? (
              <p className="od-collections__meta">No matching games.</p>
            ) : null}
            {results.length > 0 ? (
              <ul className="od-collection__picker">
                {results.map((game) => {
                  const already = existingUuids.has(game.uuid)
                  return (
                    <li key={game.uuid}>
                      <button
                        type="button"
                        className="od-collection__picker-item"
                        disabled={already || addingUuid === game.uuid}
                        onClick={() => handleAdd(game)}
                      >
                        <strong>{game.name}</strong>
                        <span>
                          {already ? 'Already added' : addingUuid === game.uuid ? 'Adding…' : 'Add'}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : null}
            {addError ? (
              <PageStatus
                error={addError}
                errorMessage={addError.message || 'Unable to add that game.'}
                className="od-collections__error"
              />
            ) : null}
          </details>
        ) : null}
      </div>
    </>
  )
}
