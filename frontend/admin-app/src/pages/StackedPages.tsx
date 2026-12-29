import { tServer } from '@oneirodex/ui'
import { ChallengeSolverPanel } from '../components/ChallengeSolverPanel'
import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { StackedPage } from '../components/Page'
import { HUB_LINKS, panelForPath, panelSlug, type AdminSectionId } from '../components/navConfig'
import { CommunityChatSettingsPanel } from '../components/CommunityChatSettingsPanel'
import { MetadataProvidersSettingsPanel } from '../components/MetadataProvidersSettingsPanel'
import { ProviderInventoryPanel } from '../components/ProviderInventoryPanel'
import { ServerSettingsPanel } from '../components/ServerSettingsPanel'
import { FeaturePreferencesPanel } from '../components/FeaturePreferencesPanel'
import { HardlinkPipelinePanel } from '../components/HardlinkPipelinePanel'
import { NoctifluxPanel } from '../components/NoctifluxPanel'
import { AiAssistPage } from './AiAssistPage'
import { AnnouncementsPage } from './AnnouncementsPage'
import { ArrPage } from './ArrPage'
import { ChatEmojiPage } from './ChatEmojiPage'
import { ExtensionsPage } from './ExtensionsPage'
import { IgdbSettingsPage } from './IgdbSettingsPage'
import { InvitesPage } from './InvitesPage'
import { NewsletterPage } from './NewsletterPage'
import { OidcSettingsPage } from './OidcSettingsPage'
import { PluginsPage } from './PluginsPage'
import { QualityProfilesPage } from './QualityProfilesPage'
import { ReferenceSetsPage } from './ReferenceSetsPage'
import { ScanFiltersPage } from './ScanFiltersPage'
import { ScanMatchSettingsPage } from './ScanMatchSettingsPage'
import { SmtpPage } from './SmtpPage'
import { StoragePage } from './StoragePage'
import { ThemesPage } from './ThemesPage'
import { WhitelistPage } from './WhitelistPage'

/**
 * A rail row that used to be several pages. The panels come from the row's
 * `panels` list in navConfig, in that order, so the rail, the command palette
 * and the page cannot disagree. A panel label with no element here is a
 * search-only alias (for example Invite quotas, which is part of Invites).
 */
function Stacked({
  section,
  row,
  lede,
  elements,
}: {
  section: AdminSectionId
  row: string
  lede?: ReactNode
  elements: Record<string, ReactNode>
}) {
  const { pathname, hash } = useLocation()
  const link = HUB_LINKS[section].find((item) => item.label === row)
  const panels = (link?.panels || [])
    .filter((panel) => elements[panel.label] !== undefined)
    .map((panel) => ({
      id: panelSlug(panel),
      label: tServer(panel.label),
      element: elements[panel.label],
    }))
  return (
    <StackedPage
      title={tServer(row)}
      lede={lede}
      panels={panels}
      focus={panelForPath(link, pathname, hash)}
    />
  )
}

export function LibraryRulesPage() {
  return (
    <Stacked
      section="libraries"
      row="Rules"
      lede="What a scan picks up and how it matches games."
      elements={{
        'Scan filters': <ScanFiltersPage />,
        'File extensions': <ExtensionsPage />,
        'Scan / match policy': (
          <>
            <ScanMatchSettingsPage />
            <ServerSettingsPanel groups={['scanning', 'local-metadata']} title="Scan settings" />
          </>
        ),
        'ROM reference sets': <ReferenceSetsPage />,
      }}
    />
  )
}

export function MemberAccessPage() {
  return (
    <Stacked
      section="members"
      row="Access"
      lede="Who can join: invites, quotas and the signup whitelist."
      elements={{
        Invites: (
          <>
            <InvitesPage />
            <ServerSettingsPanel groups={['invites']} />
          </>
        ),
        Whitelist: <WhitelistPage />,
      }}
    />
  )
}

export function CommunityPage() {
  return (
    <Stacked
      section="members"
      row="Community"
      lede="Household chat emoji and the optional community chat link."
      elements={{
        'Chat emoji': <ChatEmojiPage />,
        'Community chat': (
          <>
            <CommunityChatSettingsPanel />
            <FeaturePreferencesPanel
              keys={['allow_children_in_household_lobby']}
              title="Voice lobby"
            />
          </>
        ),
      }}
    />
  )
}

export function LookPage() {
  return (
    <Stacked
      section="experience"
      row="Look"
      lede="Themes, loading motifs and interface switches. Cover art lives in Cover Art Studio."
      elements={{
        Themes: (
          <>
            <ThemesPage />
            <ServerSettingsPanel groups={['interface']} />
          </>
        ),
      }}
    />
  )
}

export function MessagesPage() {
  return (
    <Stacked
      section="experience"
      row="Messages"
      lede="Announcements on the member home page, and the email newsletter."
      elements={{
        Announcements: <AnnouncementsPage />,
        Newsletter: (
          <>
            <ServerSettingsPanel groups={['newsletter']} />
            <NewsletterPage />
          </>
        ),
      }}
    />
  )
}

export function MetadataPage() {
  return (
    <Stacked
      section="connections"
      row="Metadata"
      lede="Where game details and artwork come from."
      elements={{
        IGDB: <IgdbSettingsPage />,
        'Artwork & secondary': (
          <>
            <MetadataProvidersSettingsPanel />
            <ServerSettingsPanel groups={['image-downloads', 'hltb']} />
          </>
        ),
        'Provider status': <ProviderInventoryPanel />,
      }}
    />
  )
}

export function DownloadsPipelinePage() {
  return (
    <Stacked
      section="connections"
      row="Downloads"
      lede="Indexers and download clients, release quality rules, hardlinks, and Noctiflux file processing."
      elements={{
        'Arr module and indexers': (
          <>
            <ArrPage />
            <ChallengeSolverPanel />
          </>
        ),
        'Quality profiles': <QualityProfilesPage />,
        'Storage / hardlinks': (
          <>
            <StoragePage />
            <HardlinkPipelinePanel />
          </>
        ),
        Noctiflux: <NoctifluxPanel />,
      }}
    />
  )
}

export function MailSsoPage() {
  return (
    <Stacked
      section="connections"
      row="Mail & SSO"
      lede="Outbound mail for invites and resets, and optional single sign-on."
      elements={{ SMTP: <SmtpPage />, 'OIDC / SSO': <OidcSettingsPage /> }}
    />
  )
}

export function PluginsAiPage() {
  return (
    <Stacked
      section="connections"
      row="Plugins & AI"
      lede="Connector registry, game-list exports, and AI helpers."
      elements={{ 'Plugins & exports': <PluginsPage />, 'AI assist': <AiAssistPage /> }}
    />
  )
}
