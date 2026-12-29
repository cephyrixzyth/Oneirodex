import { useEffect, useState } from 'react'
import { Button, confirmAction } from '@oneirodex/ui'
import { createFeed, fetchFeeds, revokeFeed, type CreatedFeed, type ListFeed } from '../api/feeds'
import { PageStatus } from './PageStatus'
import { showToast } from '../utils/toast'

type Shelf = { uuid: string; name: string }

function feedLabel(feed: ListFeed, shelves: Shelf[]) {
  if (feed.kind === 'favorites') return 'Favorites'
  if (feed.kind === 'wishlist') return 'Wishlist'
  if (feed.kind === 'releases') return 'Release calendar'
  if (feed.kind === 'nights') return 'Game nights'
  return shelves.find((shelf) => shelf.uuid === feed.collection_uuid)?.name || 'Shelf'
}

/** INSP-26: private RSS/JSON links to a member's shelves, favorites or wishlist. */
export function ListFeedsPanel({ shelves }: { shelves: Shelf[] }) {
  const [feeds, setFeeds] = useState<ListFeed[] | null>(null)
  const [choice, setChoice] = useState('favorites')
  const [created, setCreated] = useState<CreatedFeed | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    // A failed list read leaves the panel usable; actions report their own errors.
    fetchFeeds()
      .then(setFeeds)
      .catch(() => setFeeds([]))
  }, [])

  async function make() {
    setBusy(true)
    setError(null)
    try {
      const result =
        choice === 'favorites' ||
        choice === 'wishlist' ||
        choice === 'releases' ||
        choice === 'nights'
          ? await createFeed(choice)
          : await createFeed('collection', choice)
      setCreated(result)
      setFeeds((rows) => [...(rows || []), result.feed])
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      showToast('Link copied', 'success')
    } catch {
      showToast('Could not copy. Select the link and copy it by hand.', 'error')
    }
  }
  async function revoke(feed: ListFeed) {
    const confirmed = await confirmAction({
      title: 'Revoke this feed link?',
      body: `The ${feedLabel(feed, shelves)} link stops working in every reader that follows it. This cannot be undone; you can make a new link after.`,
      confirmLabel: 'Revoke link',
    })
    if (!confirmed) return
    setBusy(true)
    setError(null)
    try {
      await revokeFeed(feed.id)
      setFeeds((rows) => (rows || []).filter((row) => row.id !== feed.id))
      if (created?.feed.id === feed.id) setCreated(null)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="od-collections__feeds" aria-labelledby="list-feeds-heading">
      <h2 id="list-feeds-heading">Feeds</h2>
      <p className="od-details-page__muted">
        A feed link lets a feed reader or another site follow a list. Anyone with the link can see
        the game names on it, so share it with care and revoke it when you are done.
      </p>
      <div className="od-collections__feed-form od-field-row">
        <label>
          List{' '}
          <select value={choice} onChange={(event) => setChoice(event.target.value)}>
            <option value="favorites">Favorites</option>
            <option value="wishlist">Wishlist</option>
            <option value="releases">Release calendar</option>
            <option value="nights">Game nights</option>
            {shelves.map((shelf) => (
              <option key={shelf.uuid} value={shelf.uuid}>
                {shelf.name}
              </option>
            ))}
          </select>
        </label>
        <Button type="button" disabled={busy} onClick={() => void make()}>
          Make a feed link
        </Button>
      </div>
      <PageStatus error={error} />
      {created ? (
        <p role="status">
          Copy these now; they are shown once. RSS: <code>{created.rss_url}</code>{' '}
          <Button type="button" size="sm" onClick={() => void copyLink(created.rss_url)}>
            Copy RSS link
          </Button>{' '}
          · JSON: <code>{created.json_url}</code>{' '}
          <Button type="button" size="sm" onClick={() => void copyLink(created.json_url)}>
            Copy JSON link
          </Button>
          {created.ics_url ? (
            <>
              {' '}
              · Calendar: <code>{created.ics_url}</code>{' '}
              <Button type="button" size="sm" onClick={() => void copyLink(created.ics_url!)}>
                Copy calendar link
              </Button>
            </>
          ) : null}
        </p>
      ) : null}
      {feeds?.length ? (
        <ul className="od-collections__feed-list">
          {feeds.map((feed) => (
            <li key={feed.id}>
              {feedLabel(feed, shelves)} · link starting {feed.token_hint}…
              {feed.last_read_at
                ? ` · last read ${feed.last_read_at.slice(0, 10)}`
                : ' · not read yet'}{' '}
              <Button type="button" size="sm" disabled={busy} onClick={() => void revoke(feed)}>
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
