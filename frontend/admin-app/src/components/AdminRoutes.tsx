import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { ArtStudioPage } from '../pages/ArtStudioPage'
import { ImagesPage } from '../pages/ImagesPage'
import { IntegrationsPage } from '../pages/IntegrationsPage'
import { LibrariesPage } from '../pages/LibrariesPage'
import { NativeLibrariesPage, NativeLibraryAddPage } from '../pages/NativeLibrariesPage'
import { OpsPage } from '../pages/OpsPage'
import { OwnershipDiagnosticsPage } from '../pages/OwnershipDiagnosticsPage'
import { RemotePlayPage } from '../pages/RemotePlayPage'
import { NativePortsPage } from '../pages/NativePortsPage'
import { AttractModePage } from '../pages/AttractModePage'
import { FeaturesPage } from '../pages/FeaturesPage'
import { ServerSettingsPage } from '../pages/ServerSettingsPage'
import { NewsletterPage } from '../pages/NewsletterPage'
import { DownloadsPage } from '../pages/DownloadsPage'
import { StatisticsPage } from '../pages/StatisticsPage'
import { ScanUnmatchedPage } from '../pages/ScanUnmatchedPage'
import { SuspectedMismatchesPage } from '../pages/SuspectedMismatchesPage'
import { OrganizeUpdatesPage } from '../pages/OrganizeUpdatesPage'
import { ManualIdentifyPage } from '../pages/ManualIdentifyPage'
import { EditGameImagesPage } from '../pages/EditGameImagesPage'
import { ScansPage } from '../pages/ScansPage'
import { ScanControlsPage } from '../pages/ScanControlsPage'
import { DiscoverySectionsPage } from '../pages/DiscoverySectionsPage'
import { SupportInboxPage } from '../pages/SupportInboxPage'
import { ThemeAuthoringPage } from '../pages/ThemeAuthoringPage'
import { SystemDangerPage } from '../pages/SystemDangerPage'
import { UsersPage } from '../pages/UsersPage'
import { HubPage } from './HubPage'
import { DetailLayoutPage } from '../pages/DetailLayoutPage'
import { AchievementsPage } from '../pages/AchievementsPage'
import {
  CommunityPage,
  DownloadsPipelinePage,
  LibraryRulesPage,
  LookPage,
  MailSsoPage,
  MemberAccessPage,
  MessagesPage,
  MetadataPage,
  PluginsAiPage,
} from '../pages/StackedPages'
import { EmulatorsPage } from '../pages/EmulatorsPage'
import { AdminHelpPage } from '../pages/AdminHelpPage'
import { LibraryEditorPage } from '../pages/LibraryEditorPage'

/**
 * Explicit admin route table.
 *
 * Admin regroup V1: several rail pages are now one page that stacks the old
 * ones as panels (pages/StackedPages.tsx). Every old URL still routes — to the
 * combined page, which scrolls to that URL's panel — so bookmarks and the
 * backend's static route list keep working unchanged. Prefix families collapse
 * onto one element via a `/*` splat so same-section navigation does not
 * remount.
 */

/** The old Scanning page is now the scan drawer on the Library table. */
function ScanDrawerRedirect() {
  const { search } = useLocation()
  const library = new URLSearchParams(search).get('library_uuid')
  return <Navigate replace to={`/libraries?scan=${encodeURIComponent(library || 'pick')}`} />
}

function ScanManagementRoute() {
  const location = useLocation()
  const { search, hash } = location
  const tab = new URLSearchParams(search).get('active_tab') || 'auto'
  if (tab === 'jobs') return <ScansPage />
  if (tab === 'manual' || hash === '#manual-identify') return <ScanControlsPage />
  if (tab === 'tools' || tab === 'libraries') return <Navigate replace to="/libraries" />
  if (tab === 'unmatched') return <ScanUnmatchedPage />
  if (tab === 'mismatches') return <SuspectedMismatchesPage />
  if (tab === 'organize_updates') return <OrganizeUpdatesPage />
  if (tab === 'scan_filters') return <Navigate replace to="/admin/edit_filters" />
  if (tab === 'file_extensions') return <Navigate replace to="/admin/extensions" />
  if (tab === 'image_queue') return <ImagesPage />
  return <ScanDrawerRedirect />
}

function UnmatchedCompatibilityRoute() {
  const location = useLocation()
  return <Navigate replace to="/scan_management?active_tab=unmatched" state={location.state} />
}

export function AdminRoutes() {
  return (
    <Routes>
      <Route path="/admin" element={<OpsPage showBootIndicators={false} />} />
      <Route path="/admin/dashboard" element={<OpsPage showBootIndicators={false} />} />

      <Route path="/admin/support" element={<SupportInboxPage />} />
      <Route path="/admin/help" element={<AdminHelpPage />} />
      <Route path="/admin/whitelist" element={<MemberAccessPage />} />
      <Route path="/admin/invites" element={<MemberAccessPage />} />
      <Route path="/admin/manage_invites" element={<MemberAccessPage />} />
      <Route path="/admin/plugins" element={<PluginsAiPage />} />
      <Route path="/admin/extensions" element={<LibraryRulesPage />} />
      {/* The Settings hub is retired: its rows are rail pages now. */}
      <Route
        path="/admin/settings"
        element={<Navigate replace to="/admin/new_server_settings" />}
      />
      {/* No data-admin-render="spa" themes template today — App renders chrome
          only for this path, so this element is not reached. Wired so the route
          exists the moment the template flips. */}
      <Route path="/admin/themes" element={<LookPage />} />
      <Route path="/admin/themes/readme" element={<ThemeAuthoringPage />} />
      <Route path="/admin/themes/*" element={<LookPage />} />
      <Route path="/admin/art_studio" element={<ArtStudioPage />} />
      <Route path="/admin/images" element={<ImagesPage />} />
      <Route path="/admin/remote_play" element={<RemotePlayPage />} />
      <Route path="/admin/native_ports" element={<NativePortsPage />} />
      <Route path="/admin/quality_profiles" element={<DownloadsPipelinePage />} />
      <Route path="/admin/storage" element={<DownloadsPipelinePage />} />
      <Route path="/admin/noctiflux" element={<DownloadsPipelinePage />} />
      <Route path="/admin/smtp_settings" element={<MailSsoPage />} />
      <Route path="/admin/attract_mode_settings" element={<AttractModePage />} />
      <Route path="/admin/igdb_settings" element={<MetadataPage />} />
      <Route path="/admin/chat_emoji" element={<CommunityPage />} />
      <Route path="/admin/features" element={<FeaturesPage />} />
      <Route path="/admin/reference_sets" element={<LibraryRulesPage />} />
      <Route path="/admin/scan_match" element={<LibraryRulesPage />} />
      <Route path="/admin/users/*" element={<UsersPage />} />
      <Route path="/admin/system/danger/*" element={<SystemDangerPage />} />
      <Route path="/admin/ops/*" element={<OpsPage />} />
      <Route path="/admin/announcements" element={<MessagesPage />} />
      <Route path="/admin/integrations" element={<IntegrationsPage />} />
      <Route path="/admin/ownership" element={<OwnershipDiagnosticsPage />} />
      <Route path="/admin/edit_filters" element={<LibraryRulesPage />} />

      {/* "Libraries & scans" — keep the direct add entry focused while the
          remaining management paths share the consolidated library views. */}
      <Route path="/libraries" element={<NativeLibrariesPage />} />
      <Route path="/admin/library/add" element={<NativeLibraryAddPage />} />
      <Route path="/admin/library/edit/:libraryUuid" element={<LibraryEditorPage />} />
      <Route path="/libraries/*" element={<LibrariesPage />} />
      <Route path="/admin/library/*" element={<LibrariesPage />} />
      <Route path="/admin/filters/*" element={<LibrariesPage />} />
      <Route path="/scan_management/*" element={<LibrariesPage />} />
      <Route path="/scan_management" element={<ScanManagementRoute />} />
      <Route
        path="/scan_manual_folder"
        element={<Navigate replace to="/scan_management?active_tab=manual" />}
      />

      {/* Remaining settings modules. */}
      <Route path="/admin/detail_layout" element={<DetailLayoutPage />} />
      <Route path="/admin/ai" element={<PluginsAiPage />} />
      <Route path="/admin/arr" element={<DownloadsPipelinePage />} />
      <Route path="/admin/achievements" element={<AchievementsPage />} />
      <Route path="/admin/emulator_profiles" element={<EmulatorsPage />} />
      <Route path="/admin/new_server_settings" element={<ServerSettingsPage />} />

      <Route path="/admin/newsletter" element={<MessagesPage />} />
      <Route path="/admin/newsletter/:newsletterId" element={<NewsletterPage />} />
      <Route path="/admin/integrations/oidc" element={<MailSsoPage />} />
      <Route path="/admin/manage-downloads" element={<DownloadsPage />} />
      <Route path="/admin/statistics" element={<StatisticsPage />} />
      <Route
        path="/admin/scan-jobs"
        element={<Navigate replace to="/scan_management?active_tab=jobs" />}
      />
      <Route path="/admin/scan-controls" element={<ScanDrawerRedirect />} />
      <Route path="/add_game_manual" element={<ManualIdentifyPage />} />
      <Route path="/game_edit/:gameUuid" element={<ManualIdentifyPage />} />
      <Route path="/edit_game_images/:gameUuid" element={<EditGameImagesPage />} />
      <Route path="/admin/unmatched" element={<UnmatchedCompatibilityRoute />} />
      {/* Discovery shelves, newsletter, announcements, attract mode. */}
      <Route path="/admin/discovery_sections" element={<DiscoverySectionsPage />} />
      <Route
        path="/admin/content/*"
        element={<Navigate replace to="/admin/discovery_sections" />}
      />

      {/* The old switch `default`. */}
      <Route
        path="*"
        element={<HubPage title="Admin" lede="Pick a section from the rail on the left." />}
      />
    </Routes>
  )
}
