import { OneiTonight } from '../onei/OneiScene'

type EmptyStateProps = {
  initialConfig: {
    libraryCount?: number
    gamesCount?: number
    scanHasRun?: boolean
    unmatchedCount?: number
    isAdmin?: boolean
  }
  t: (key: string, vars?: Record<string, string | number>) => string
}

/**
 * Why the catalog is empty — three situations, three sentences (UID-043).
 *
 * The blank grid used to have two branches, so "no scan has ever run" and "a
 * scan ran and matched nothing" produced the same line. The shipped copy was
 * written to be *true* in both cases rather than useful in either, which left
 * an operator with a misconfigured scan path no hint that anything had gone
 * wrong. `scanHasRun` and `unmatchedCount` come from the shell payload.
 *
 * Voice follows UID-041: playful while nothing is wrong (no library yet,
 * nothing scanned yet), plain once something has actually failed.
 */
export function EmptyState({ initialConfig, t }: EmptyStateProps) {
  if (initialConfig.libraryCount === 0) {
    return (
      <>
        {/* Onei keeps the lantern route while the shelves are empty. */}
        <OneiTonight />
        <p>
          {initialConfig.isAdmin
            ? t('No libraries found. Add a library to get started.')
            : t('No libraries are available.')}
        </p>
      </>
    )
  }

  if (initialConfig.gamesCount === 0) {
    // A scan has run and still nothing landed — that is a fault to report, not
    // an empty shelf to be cheerful about.
    if (initialConfig.scanHasRun) {
      const unmatched = initialConfig.unmatchedCount
      // Unmatched is an admin screen, so only an admin is pointed at it; a
      // member being told about forty unmatched folders can do nothing with it.
      return (
        <p>
          {initialConfig.isAdmin && unmatched && unmatched > 0
            ? t(
                'A scan finished without matching anything. {count} folders are waiting in Unmatched.',
                { count: unmatched },
              )
            : t('A scan finished without matching anything.')}
        </p>
      )
    }
    return (
      <>
        <OneiTonight />
        <p>{t('No games found in your libraries.')}</p>
      </>
    )
  }

  return (
    <>
      <OneiTonight className="od-onei--compact" />
      <p>{t('No games match the current filters.')}</p>
    </>
  )
}
