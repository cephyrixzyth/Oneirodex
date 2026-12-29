import { useShellConfig, useViewer } from '@oneirodex/ui'
import { usesNewChrome } from '../chrome/usesNewChrome'
import { AutomationRules } from './libraryCare/AutomationRules'
import { CleanupRules } from './libraryCare/CleanupRules'
import { ContentWarnings } from './libraryCare/ContentWarnings'
import { LeavingSoon } from './libraryCare/LeavingSoon'
import '../components/ThingFields.css'
import '../components/libraryFilters.css'
import './HouseholdPages.css'

/** Games that may leave, what to be warned about, and for admins the rules behind it. */
export function LibraryCarePage() {
  const useNewChrome = usesNewChrome(useShellConfig())
  const { isAdmin } = useViewer()
  return (
    <div className="od-more-page od-household">
      {useNewChrome ? null : (
        <div className="od-page-header">
          <h1>Library care</h1>
        </div>
      )}
      <LeavingSoon />
      <ContentWarnings />
      {isAdmin ? (
        <>
          <CleanupRules />
          <AutomationRules />
        </>
      ) : null}
    </div>
  )
}
