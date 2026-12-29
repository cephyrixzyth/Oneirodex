import { useEffect } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useResource } from '@oneirodex/ui'
import { fetchGameDetails } from '../api/gameDetails'
import { PageStatus } from '../components/PageStatus'
import { browserPlayHref } from './gameDetails/browserPlayHref'

/** Where a tag or a printed code leads: the game's page, or straight into the game. */
export function TapPage() {
  const { uuid = '' } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const start = params.get('do') === 'play'
  const { data, error, reload } = useResource(
    ['tap', uuid],
    ({ signal }) => fetchGameDetails(uuid, { signal }),
    { enabled: start },
  )

  useEffect(() => {
    const page = `/game_details/${encodeURIComponent(uuid)}`
    if (!start) {
      navigate(page, { replace: true })
      return
    }
    if (!data) return
    const play = browserPlayHref(data, '')
    // A game that no longer starts in the browser still has its page.
    if (play) window.location.replace(play)
    else navigate(page, { replace: true })
  }, [data, navigate, start, uuid])

  return (
    <PageStatus
      loading={!error}
      error={error}
      loadingMessage="Opening the game…"
      errorMessage="This game cannot be opened. It may have left the library, or your account cannot see it."
      onRetry={reload}
    />
  )
}
