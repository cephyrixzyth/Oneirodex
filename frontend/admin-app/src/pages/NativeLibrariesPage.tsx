import { useState } from 'react'
import { Button, type ActionMenuIconName } from '@oneirodex/ui'
import { MenuButton } from '../components/libraries/MenuButton'
import { LibrariesPanel } from '../components/LibrariesPanel'
import { LibraryDoctorPanel } from '../components/LibraryDoctorPanel'
import { RenameGamePanel } from '../components/RenameGamePanel'
import { LibraryFreshnessPanel } from '../components/LibraryFreshnessPanel'
import { DiskHealthPanel } from '../components/DiskHealthPanel'
import { AccessFeaturesPanel } from '../components/AccessFeaturesPanel'
import { AgeRatingsPanel } from '../components/AgeRatingsPanel'
import { RommImportPanel } from '../components/RommImportPanel'
import { Page } from '../components/Page'
import { ScanConflictModal } from '../components/ScanConflictModal'
import { useLibraryRefreshAll } from '../hooks/useLibraryRefreshAll'
import { CreateLibraryForm } from '../components/CreateLibraryForm'

import { useNavigate } from 'react-router-dom'
import { AdminLink } from '../components/AdminLink'

export function NativeLibraryAddPage() {
  const navigate = useNavigate()
  return (
    <Page title="Create library">
      <div className="od-admin-panel__toolbar">
        <AdminLink className="od-cbtn" to="/libraries">
          Back to libraries
        </AdminLink>
      </div>
      <CreateLibraryForm onComplete={() => navigate('/libraries')} />
    </Page>
  )
}

type LibraryTool = 'names' | 'rename' | 'updates' | 'disk' | 'ages' | 'access' | 'romm'

const LIBRARY_TOOLS: Array<{ id: LibraryTool; label: string; icon: ActionMenuIconName }> = [
  { id: 'names', label: 'Tidy folder names', icon: 'broom' },
  { id: 'rename', label: 'Rename one game', icon: 'edit' },
  { id: 'updates', label: 'Check for updates', icon: 'refresh' },
  { id: 'disk', label: 'Disk health', icon: 'scan' },
  { id: 'ages', label: 'Age ratings', icon: 'lock' },
  { id: 'access', label: 'Accessibility options', icon: 'info' },
  { id: 'romm', label: 'Import from RomM', icon: 'download' },
]

export function NativeLibrariesPage() {
  const { conflictOpen, refreshing, startRefreshAll, onConflictChoose, onConflictClose } =
    useLibraryRefreshAll()
  const [tool, setTool] = useState<LibraryTool | null>(null)

  return (
    <Page title="Libraries">
      <LibrariesPanel
        managementActions={
          <>
            <MenuButton
              label="Library tools"
              align="start"
              items={LIBRARY_TOOLS.map((item) => ({
                label: item.label,
                icon: item.icon,
                onSelect: () => setTool(item.id),
              }))}
            >
              Library tools ▾
            </MenuButton>
            <Button
              type="button"
              className="od-btn--secondary"
              onClick={() => void startRefreshAll()}
              disabled={refreshing}
              title="Rescan every library with its last scan settings"
            >
              {refreshing ? 'Starting…' : 'Scan all'}
            </Button>
          </>
        }
      >
        {tool ? (
          <div className="od-libraries-tool">
            <div className="od-libraries-add__close">
              <button type="button" className="od-cbtn" onClick={() => setTool(null)}>
                Close tool
              </button>
            </div>
            {tool === 'names' ? <LibraryDoctorPanel defaultOpen /> : null}
            {tool === 'rename' ? <RenameGamePanel defaultOpen /> : null}
            {tool === 'updates' ? <LibraryFreshnessPanel defaultOpen /> : null}
            {tool === 'disk' ? <DiskHealthPanel /> : null}
            {tool === 'ages' ? <AgeRatingsPanel /> : null}
            {tool === 'access' ? <AccessFeaturesPanel /> : null}
            {tool === 'romm' ? <RommImportPanel /> : null}
          </div>
        ) : null}
      </LibrariesPanel>
      <ScanConflictModal
        open={conflictOpen}
        busy={refreshing}
        onChoose={onConflictChoose}
        onClose={onConflictClose}
      />
    </Page>
  )
}
