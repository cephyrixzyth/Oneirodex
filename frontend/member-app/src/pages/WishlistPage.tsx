import { useState } from 'react'
import { fetchWishedSubscriptions } from '../api/evenings'
import { deleteRequest, fetchRequests, resolveRequest } from '../api/wishlist'
import { ContextBar, Popover } from '../chrome/ContextBar'
import { formatLocaleDate } from '../utils/formatLocaleDate'
import { EmptyNote } from '../components/EmptyNote'
import { PageStatus } from '../components/PageStatus'
import { RequestForm, WISHLIST_QUERY_KEY } from './wishlist/RequestForm'
import { useWishPrices, WishPriceBar, WishPriceLine } from './wishlist/WishPrices'
import './WishlistPage.css'
import { useResource, useResourceMutation, useShellConfig } from '@oneirodex/ui'
import { OneiTonight } from '../onei/OneiScene'

const RESOLVE_ACTIONS = [
  { status: 'approved', label: 'Approve' },
  { status: 'rejected', label: 'Reject' },
  { status: 'fulfilled', label: 'Fulfilled' },
]

export function WishlistPage() {
  const shellConfig = useShellConfig()
  const isLibrarian = Boolean(shellConfig.isLibrarian ?? shellConfig.isAdmin)
  const useNewChrome = Boolean(shellConfig.enableNewChrome)
  const [showAll, setShowAll] = useState(false)
  const [actionError, setActionError] = useState<any>(null)
  const [busyId, setBusyId] = useState<any>(null)

  const all = isLibrarian && showAll

  const {
    data: requests,
    loading,
    error,
    reload,
  } = useResource(['wishlist', { all }], ({ signal }) =>
    fetchRequests({ all, signal }).then((data) =>
      Array.isArray(data.requests) ? data.requests : [],
    ),
  )

  // Only the member's own wishes are looked up, and only where an admin turned it on.
  const { data: included } = useResource(
    [...WISHLIST_QUERY_KEY, 'subscriptions'],
    fetchWishedSubscriptions,
  )

  // Prices are for the member's own open wishes, so not while everybody's are listed.
  const priced = all
    ? []
    : (requests ?? []).filter((item: LooseProps) => ['pending', 'approved'].includes(item.status))
  const prices = useWishPrices(priced)

  // Each write refetches the list — `invalidateQueries(['wishlist'])` matches
  // both the `{ all: false }` and `{ all: true }` views, which is exactly the
  // old `reloadCount` bump.
  const cancelMutation = useResourceMutation<unknown, string>((id) => deleteRequest(id), {
    invalidate: [WISHLIST_QUERY_KEY],
  })
  const resolveMutation = useResourceMutation<unknown, LooseProps>(
    ({ id, status }) => resolveRequest(id, { status }),
    {
      invalidate: [WISHLIST_QUERY_KEY],
    },
  )

  async function handleCancel(id: any) {
    setBusyId(id)
    setActionError(null)
    try {
      await cancelMutation.mutateAsync(id)
    } catch (err: any) {
      setActionError(err)
    } finally {
      setBusyId(null)
    }
  }

  async function handleResolve(id: any, status: any) {
    setBusyId(id)
    setActionError(null)
    try {
      await resolveMutation.mutateAsync({ id, status })
    } catch (err: any) {
      setActionError(err)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <>
      {useNewChrome ? (
        <ContextBar
          /* Views + Request a title share one fused od-cbtn-group (Library
             Apply/Clear shape). SegmentedViews would leave Request as a peer
             pill with a star; librarians need My requests | Everyone’s |
             Request a title as one outlined control. Members only get Request. */
          summary={requests ? `${requests.length} requests` : null}
          actions={
            <div className="od-cbtn-group" role="group" aria-label="Wishlist">
              {isLibrarian ? (
                <>
                  <button
                    type="button"
                    className={`od-cbtn${!showAll ? ' is-on' : ''}`}
                    aria-pressed={!showAll}
                    onClick={() => setShowAll(false)}
                  >
                    My requests
                  </button>
                  <button
                    type="button"
                    className={`od-cbtn${showAll ? ' is-on' : ''}`}
                    aria-pressed={showAll}
                    onClick={() => setShowAll(true)}
                  >
                    Everyone’s
                  </button>
                </>
              ) : null}
              {/* Quiet like Library bar peers: wash only while open. */}
              <Popover label="Request a title">
                {({ close }: LooseProps) => <RequestForm onSent={close} />}
              </Popover>
            </div>
          }
        />
      ) : null}
      <div className="od-more-page od-wishlist">
        {useNewChrome ? null : (
          <>
            <div className="od-page-header od-wishlist__header">
              <div>
                <h1>Wishlist</h1>
                <p className="od-more-page__lede">
                  Request titles you’d like added to the library.
                </p>
              </div>
            </div>

            <RequestForm />
          </>
        )}

        {isLibrarian && !useNewChrome ? (
          <label className="od-wishlist__toggle">
            <input
              type="checkbox"
              checked={showAll}
              onChange={(event) => setShowAll(event.target.checked)}
            />
            Show everyone’s requests
          </label>
        ) : null}

        {actionError ? (
          <PageStatus error={actionError} className="od-wishlist__action-error" />
        ) : null}

        <PageStatus
          loading={loading}
          error={error}
          errorMessage="Unable to load wishlist."
          loadingMessage="Loading requests…"
          onRetry={reload}
        />

        {!error && requests && requests.length === 0 ? (
          <OneiTonight className="od-onei--compact" />
        ) : null}
        {!error && requests && requests.length === 0 ? (
          <EmptyNote className="od-wishlist__empty">
            {useNewChrome
              ? 'No requests yet. Use Request a title above and your librarians will take a look.'
              : 'No requests yet. Add a title above and your librarians will take a look.'}
          </EmptyNote>
        ) : null}

        {!error && requests && requests.length > 0 ? (
          <section aria-labelledby="wishlist-requests-heading">
            <div className="od-wishlist__section-head">
              <h2 id="wishlist-requests-heading">Requests</h2>
              <span className="od-wishlist__count">{requests.length}</span>
            </div>
            <WishPriceBar wishes={priced} found={prices} />
            <ul className="od-wishlist__list">
              {requests.map((item: any) => (
                <li key={item.id} className="od-wishlist__row" data-request-id={item.id}>
                  <article>
                    <div className="od-wishlist__row-head">
                      <strong>{item.title}</strong>
                      {item.system_name ? <span>{item.system_name}</span> : null}
                      <span className="od-wishlist__status" data-status={item.status}>
                        {item.status}
                      </span>
                      {item.created_at ? (
                        <time dateTime={item.created_at}>{formatLocaleDate(item.created_at)}</time>
                      ) : null}
                    </div>
                    {included?.[item.id]?.map((subscription) => (
                      <span key={subscription.service} className="od-wishlist__included">
                        Included with {subscription.name}
                        {subscription.leaving ? ', leaving soon' : ''}
                      </span>
                    ))}
                    <WishPriceLine price={prices.prices[item.id]} />
                    {item.notes ? <p className="od-wishlist__notes">{item.notes}</p> : null}
                    {item.linked_game_uuid ? (
                      <a href={`/game_details/${item.linked_game_uuid}`}>Open game</a>
                    ) : null}
                    <div className="od-wishlist__actions">
                      {isLibrarian
                        ? RESOLVE_ACTIONS.map((action) => (
                            <button
                              key={action.status}
                              type="button"
                              className="od-cbtn"
                              disabled={busyId === item.id}
                              onClick={() => handleResolve(item.id, action.status)}
                            >
                              {action.label}
                            </button>
                          ))
                        : null}
                      {isLibrarian || item.status === 'pending' ? (
                        <button
                          type="button"
                          className="od-cbtn od-cbtn--danger"
                          disabled={busyId === item.id}
                          onClick={() => handleCancel(item.id)}
                        >
                          Cancel
                        </button>
                      ) : null}
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  )
}
