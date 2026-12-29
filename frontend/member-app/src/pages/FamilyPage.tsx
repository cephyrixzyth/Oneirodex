import { useResource, useShellConfig, useViewer } from '@oneirodex/ui'
import { fetchFamily } from '../api/household'
import { usesNewChrome } from '../chrome/usesNewChrome'
import { EmptyNote } from '../components/EmptyNote'
import { PageStatus } from '../components/PageStatus'
import { ChildLimits } from './household/ChildLimits'
import { MyPlayTime } from './household/MyPlayTime'
import '../components/ThingFields.css'
import './HouseholdPages.css'

function Children() {
  const { data, loading, error, reload } = useResource(['family'], fetchFamily, {
    refetchInterval: 30000,
  })
  return (
    <>
      <p className="od-more-page__lede">
        How long each child may play, and when it is bedtime. Games played in the browser stop when
        the time is up. PC games started by the companion are counted but cannot be stopped from
        here. Every Monday you get a summary of the week.
      </p>
      <PageStatus
        loading={loading}
        error={error}
        errorMessage="Unable to load the family page."
        loadingMessage="Loading the family page…"
        onRetry={reload}
      />
      {data && !data.length ? (
        <EmptyNote>
          There are no child accounts. Give an account the child role under{' '}
          <a href="/admin/users">Users &amp; access</a>, and it shows up here.
        </EmptyNote>
      ) : null}
      {data?.map((child) => (
        <ChildLimits key={child.id} child={child} reload={reload} />
      ))}
    </>
  )
}

/** Play-time limits: an admin sets them, a child sees what is left. */
export function FamilyPage() {
  const useNewChrome = usesNewChrome(useShellConfig())
  const { isAdmin } = useViewer()
  return (
    <div className="od-more-page od-household">
      {useNewChrome ? null : (
        <div className="od-page-header">
          <h1>Family</h1>
        </div>
      )}
      {isAdmin ? <Children /> : <MyPlayTime />}
    </div>
  )
}
