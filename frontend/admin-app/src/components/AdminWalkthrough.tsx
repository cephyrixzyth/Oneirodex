import { useLocation, useNavigate } from 'react-router-dom'
import { Walkthrough, type WalkthroughStep } from '@oneirodex/ui'

export const ADMIN_WALKTHROUGH_STEPS: WalkthroughStep[] = [
  {
    section: 'Dashboard',
    title: 'Health',
    body: 'Start here to see how the server is doing: services, storage, running scans and anything that needs attention. Stats, just below it, covers how the library is used.',
    to: '/admin/dashboard',
  },
  {
    section: 'Libraries',
    title: 'All libraries',
    body: 'Add a library by picking a folder on the server and the system its games belong to, then scan it. You can also add many at once from one parent folder.',
    to: '/libraries',
  },
  {
    section: 'Libraries',
    title: 'Activity',
    body: 'Every scan, running or finished, with what it found. Stop a scan or look at past ones here.',
    to: '/scan_management?active_tab=jobs',
  },
  {
    section: 'Libraries',
    title: 'Unmatched',
    body: 'Folders a scan could not identify wait here. Fix match shows likely games, and one click applies the right one. Suspected mismatches are listed here as well.',
    to: '/scan_management?active_tab=unmatched',
  },
  {
    section: 'Libraries',
    title: 'Artwork',
    body: 'Covers and screenshots being fetched, and games that still have none.',
    to: '/admin/images',
  },
  {
    section: 'Libraries',
    title: 'Rules',
    body: 'What a scan looks for: names to ignore, file types to accept, how strict matching is, and reference lists for checking ROMs.',
    to: '/admin/edit_filters',
  },
  {
    section: 'Members',
    title: 'People',
    body: 'Everyone with an account. Add someone, change their role, or limit which libraries they can see.',
    to: '/admin/users',
  },
  {
    section: 'Members',
    title: 'Access',
    body: 'Invite people, set how many invites members can send, and choose which email addresses may register.',
    to: '/admin/invites',
  },
  {
    section: 'Members',
    title: 'Support',
    body: 'Problems members report land in this inbox.',
    to: '/admin/support',
  },
  {
    section: 'Experience',
    title: 'Home',
    body: 'Choose which shelves everyone sees on Discover and in what order. Game page, below it, does the same for the page of a single game.',
    to: '/admin/discovery_sections',
  },
  {
    section: 'Experience',
    title: 'Look',
    body: 'Manage the themes members can pick from. Messages, further down, is for announcements and newsletters.',
    to: '/admin/themes',
  },
  {
    section: 'Play',
    title: 'Emulators',
    body: 'Set up browser play for each system, including any firmware it needs. Achievements and remote play have their own pages below.',
    to: '/admin/emulator_profiles',
  },
  {
    section: 'Connections',
    title: 'Metadata',
    body: 'Game names, descriptions and covers come from IGDB. Add your IGDB keys here before the first big scan, or most games will stay unmatched.',
    to: '/admin/igdb_settings',
  },
  {
    section: 'Connections',
    title: 'Mail and sign-in',
    body: 'Connect a mail server so invites and password resets can be sent, and set up single sign-on if you use it.',
    to: '/admin/smtp_settings',
  },
  {
    section: 'System',
    title: 'Server',
    body: 'General server settings and backups. Danger zone, at the bottom of this section, holds the resets, so go there only on purpose.',
    to: '/admin/new_server_settings',
  },
  {
    section: 'System',
    title: 'Modules',
    body: 'See which features are on. Most are switched in the server’s own environment settings, and this page names the setting for each one.',
    to: '/admin/features',
  },
  {
    title: 'Find anything',
    body: 'Not sure where a setting lives? Search for it here, or press Ctrl K. Admin help in the Dashboard section has longer guides, and your account menu can replay this tour.',
    to: '/admin/dashboard',
    target: '.od-workspace-search',
  },
]

export function AdminWalkthrough() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  return (
    <Walkthrough
      id="admin"
      welcome={{
        title: 'Welcome to the admin side',
        body: 'This is where you run the server. The tour opens each page and explains what it is for, without changing any settings. You can skip it now, or stop at any point.',
      }}
      steps={ADMIN_WALKTHROUGH_STEPS}
      location={pathname + search}
      navigate={navigate}
    />
  )
}
