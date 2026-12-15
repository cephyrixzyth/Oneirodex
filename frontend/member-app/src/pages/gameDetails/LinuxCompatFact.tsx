import { useEffect, useState } from 'react'
import { fetchLinuxCompat, type LinuxCompat } from '../../api/linuxCompat'
import { safeHttpUrl } from '../../utils/safeUrl'

const TIER_LABEL: Record<string, string> = {
  platinum: 'Platinum',
  gold: 'Gold',
  silver: 'Silver',
  bronze: 'Bronze',
  borked: 'Borked',
  pending: 'Pending',
  native: 'Native',
}

const DECK_LABEL: Record<string, string> = {
  verified: 'Deck Verified',
  playable: 'Deck Playable',
  unsupported: 'Deck Unsupported',
}

function SourceLink({ href, children }: { href: string; children: string }) {
  const safe = safeHttpUrl(href)
  if (!safe) return <span className="od-details-page__anticheat-note">{children}</span>
  return (
    <span className="od-details-page__anticheat-note">
      <a href={safe} target="_blank" rel="noreferrer noopener">
        {children}
      </a>
    </span>
  )
}

/**
 * The Details "Linux / Deck" fact (INSP-11): ProtonDB tier and Steam Deck status
 * for Steam titles. Loads after the page so a slow lookup never holds it up, and
 * renders nothing when neither source knows the game.
 */
export function LinuxCompatFact({
  gameUuid,
  steamAppId,
}: {
  gameUuid: string
  steamAppId?: number | string | null
}) {
  const [compat, setCompat] = useState<LinuxCompat | null>(null)

  useEffect(() => {
    if (!gameUuid || !steamAppId) return undefined
    let live = true
    fetchLinuxCompat(gameUuid)
      .then((data) => {
        if (live) setCompat(data)
      })
      .catch(() => {
        // Compatibility is a nicety; a failed lookup simply shows nothing.
      })
    return () => {
      live = false
    }
  }, [gameUuid, steamAppId])

  if (!compat || (!compat.protondb && !compat.deck)) return null
  const proton = compat.protondb
  const deck = compat.deck
  const reports = proton ? Number(proton.reports || 0) : 0
  return (
    <>
      <dt>Linux / Deck</dt>
      <dd className="od-details-page__linux-compat">
        {proton ? (
          <>
            <span className="od-details-page__compat" data-tier={proton.tier}>
              {TIER_LABEL[proton.tier] || proton.tier}
            </span>
            <SourceLink href={proton.url}>
              {`ProtonDB, ${reports} report${reports === 1 ? '' : 's'}${
                proton.trending
                  ? `, trending ${TIER_LABEL[proton.trending] || proton.trending}`
                  : ''
              }`}
            </SourceLink>
          </>
        ) : null}
        {deck ? (
          <>
            <span className="od-details-page__compat" data-deck={deck.status}>
              {DECK_LABEL[deck.status] || deck.status}
            </span>
            <SourceLink href={deck.url}>Valve review</SourceLink>
          </>
        ) : null}
      </dd>
    </>
  )
}
