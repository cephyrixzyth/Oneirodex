import { useState } from 'react'
import { fetchWishPrice, moneyText, type WishPrice } from '../../api/tracking'

export interface WishRef {
  id: number
  title: string
}

/** One wish after another, so that the shop is asked slowly. Keeps what it found if one fails. */
export function useWishPrices(wishes: WishRef[]) {
  const [prices, setPrices] = useState<Record<number, WishPrice>>({})
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function look() {
    setBusy(true)
    setFailed(false)
    try {
      for (const wish of wishes) {
        const price = await fetchWishPrice(wish.id)
        setPrices((before) => ({ ...before, [wish.id]: price }))
      }
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return { prices, busy, failed, look }
}

/** What all wishes with a price cost together, one sum for each currency. */
export function wishTotal(prices: WishPrice[]): string {
  const sums = new Map<string, number>()
  for (const { price, currency } of prices)
    if (price) sums.set(currency ?? '', (sums.get(currency ?? '') ?? 0) + Number(price))
  return [...sums].map(([currency, sum]) => moneyText(sum, currency || null)).join(' and ')
}

export function WishPriceBar({
  wishes,
  found,
}: {
  wishes: WishRef[]
  found: ReturnType<typeof useWishPrices>
}) {
  const seen = wishes.map((wish) => found.prices[wish.id]).filter((price) => price !== undefined)
  const total = wishTotal(seen)
  if (!wishes.length) return null
  return (
    <div className="od-wishlist__prices">
      <button
        type="button"
        className="od-cbtn"
        disabled={found.busy}
        title="Asks Steam for the price of each of your open wishes, by its title"
        onClick={() => void found.look()}
      >
        {found.busy ? `Asking Steam, ${seen.length} of ${wishes.length}` : 'Look up Steam prices'}
      </button>
      <span aria-live="polite">
        {!found.busy && seen.length ? (
          <>
            {total ? `${total} for all of them. ` : ''}
            {seen.filter((price) => price.found).length} of {wishes.length} found on Steam.
          </>
        ) : null}
        {found.failed ? ' Steam did not answer. Try again in a few minutes.' : ''}
      </span>
    </div>
  )
}

export function WishPriceLine({ price }: { price: WishPrice | undefined }) {
  if (!price?.found || !price.url) return null
  return (
    <span className="od-wishlist__included">
      <a href={price.url} target="_blank" rel="noreferrer">
        {price.free
          ? 'Free on Steam'
          : price.price
            ? `${moneyText(price.price, price.currency)} on Steam`
            : 'On Steam, no price yet'}
      </a>
      {price.before ? ` instead of ${moneyText(price.before, price.currency)}` : ''}
      {price.demo_url ? (
        <>
          {' · '}
          <a href={price.demo_url} target="_blank" rel="noreferrer">
            Try the demo
          </a>
        </>
      ) : null}
    </span>
  )
}
