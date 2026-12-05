import { Page } from '../components/Page'
import { AdminLink } from '../components/AdminLink'

const ADMIN_HELP_LINKS = [
  {
    title: 'Dashboard and system health',
    description:
      'Start on Dashboard. Check storage and service status, then open Operations for diagnostic details if a service is degraded.',
    href: '/admin/dashboard',
  },
  {
    title: 'Libraries and scans',
    description:
      'Register a path and platform in Libraries, then start a scan. Open Scan Jobs to check progress and Unmatched to review entries that need attention.',
    href: '/libraries',
  },
  {
    title: 'Users and access',
    description:
      'Use Invites to onboard household members. Under Users, assign roles and review library access for each account.',
    href: '/admin/users',
  },
  {
    title: 'Themes and appearance',
    description:
      'Install and manage theme packs under Look. Members choose their appearance in Preferences.',
    href: '/admin/themes',
  },
  {
    title: 'Integrations',
    description:
      'Configure metadata providers before scanning a new collection. For a provider error, verify its configuration and run its connection check before retrying a match.',
    href: '/admin/integrations',
  },
  {
    title: 'Operations and troubleshooting',
    description:
      'If a scan fails, check the failed job, the library mount and the provider status. For playback problems, check that the selected engine is installed and review Firmware for the system.',
    href: '/admin/ops',
  },
]

export function AdminHelpPage() {
  return (
    <Page
      title="Admin help"
      lede="Set up a library, review scan results, and troubleshoot your Oneirodex server."
    >
      <div className="od-admin-panel">
        {ADMIN_HELP_LINKS.map((item) => (
          <section key={item.href} className="od-admin-panel">
            <h2>{item.title}</h2>
            <p>{item.description}</p>
            <AdminLink className="od-btn" to={item.href}>
              Open {item.title.toLowerCase()}
            </AdminLink>
          </section>
        ))}
        <p className="od-admin-lede">
          For account, playback and collection questions, open the{' '}
          <a href="/help">member help guide</a>.
        </p>
      </div>
    </Page>
  )
}
