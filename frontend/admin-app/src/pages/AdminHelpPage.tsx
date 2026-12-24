import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { Button, openWalkthrough } from '@oneirodex/ui'
import { AdminLink } from '../components/AdminLink'
import { Page } from '../components/Page'
import { RailIcon } from '../components/railIcons'
import './adminHelp.css'

type HelpTone = 'accent' | 'info' | 'success' | 'warning' | 'danger'

/**
 * The operator guide, laid out like the member Help page: a banner, one strip
 * of colour-coded topic cards, and a reading pane under it. Each topic keeps
 * its id, so `/admin/help#maintenance` still opens that topic.
 */
const sections: {
  id: string
  icon: string
  tone: HelpTone
  title: string
  summary: string
  body: ReactNode
}[] = [
  {
    id: 'quick-start',
    icon: 'dashboard',
    tone: 'accent',
    title: 'Quick start guide',
    summary: 'Set up your first library and check the results.',
    body: (
      <>
        <ol>
          <li>In Libraries, add a library and choose the system its games belong to.</li>
          <li>
            Enter the path as Oneirodex sees it. For a Docker install, use the path inside the
            container and confirm that the library mount is readable.
          </li>
          <li>
            Choose file-based scanning for individual ROMs or folder-based scanning for games kept
            in separate directories. Start the scan from the library row.
          </li>
          <li>
            Follow the job in Activity. Open Unmatched to review anything that needs a decision.
          </li>
          <li>
            Open the member Library and check a few games for the correct title, system, and
            playback options.
          </li>
        </ol>
        <p>
          Set the system before scanning. It limits the candidates the matcher considers and helps
          distinguish releases with the same title.
        </p>
      </>
    ),
  },
  {
    id: 'system-overview',
    icon: 'server',
    tone: 'info',
    title: 'System overview',
    summary: 'How the server, catalog, and member app fit together.',
    body: (
      <>
        <p>
          Oneirodex indexes the games in your libraries and uses enabled metadata providers for
          descriptions and artwork. The member app shows what each account can browse and the
          available ways to play.
        </p>
        <ul>
          <li>
            Use Health for a quick check of storage and services. Operations adds detailed
            diagnostics and recent logs.
          </li>
          <li>
            Set up provider credentials in Integrations and use the connection check before starting
            a large scan.
          </li>
          <li>
            Manage themes and the rail logo link in Look. Members can choose their own appearance in
            Preferences.
          </li>
        </ul>
        <AdminLink to="/admin/dashboard">Open Health</AdminLink>
      </>
    ),
  },
  {
    id: 'library-management',
    icon: 'libraries',
    tone: 'success',
    title: 'Library management',
    summary: 'Organize libraries and resolve unmatched games.',
    body: (
      <>
        <h3>Creating libraries</h3>
        <p>
          Use separate libraries for collections with different systems, scan modes, or access
          needs. Give each library a name members can recognize. Choose the directory level that
          contains the folders or files to scan.
        </p>
        <h3>Resolving unmatched entries</h3>
        <p>
          Open Unmatched and read the reason beside the entry. A provider may have returned no
          candidate, found several plausible titles, or disagreed with another catalog. Check the
          system and edit the search in the table before choosing a match.
        </p>
        <p>
          When an existing match is wrong or duplicated, send the affected entries back to the scan
          queue. Select several rows to retry them together. Review the new results before taking
          action on duplicates.
        </p>
        <AdminLink to="/libraries">Open libraries and scans</AdminLink>
      </>
    ),
  },
  {
    id: 'user-management',
    icon: 'users',
    tone: 'warning',
    title: 'User management and access control',
    summary: 'Invitations, email rules, roles, and library access.',
    body: (
      <>
        <h3>Invite a member</h3>
        <p>
          Open Invites and create an invitation for the person joining. Check the server URL before
          sharing the link, especially if members connect through a reverse proxy. Review
          outstanding invitations and revoke links that are no longer needed.
        </p>
        <h3>Control registration and access</h3>
        <p>
          Review the email whitelist and invitation settings under Member access. After
          registration, use Users to check the person’s role and library access. Reserve the
          administrator role for people who manage the server.
        </p>
        <AdminLink to="/admin/invites">Open member access</AdminLink>
      </>
    ),
  },
  {
    id: 'scanning',
    icon: 'unmatched',
    tone: 'info',
    title: 'Scanning and content management',
    summary: 'Matching, scan options, updates, and extras.',
    body: (
      <>
        <h3>How catalog checks affect matching</h3>
        <p>
          The scanner can compare an IGDB result with exact title matches from enabled secondary
          providers. A disagreement can send an entry to review even if one provider returned a
          confident result. Compare the proposed titles and platforms before approving it.
        </p>
        <h3>Scan a maintained collection</h3>
        <ul>
          <li>
            Keep names close to the title and preserve meaningful system, region, or edition hints.
          </li>
          <li>
            Review the scan filters and match policy before changing how a large collection is
            indexed.
          </li>
          <li>
            Confirm the mount is present and healthy before using Remove missing. An unavailable
            mount can make existing games appear absent.
          </li>
        </ul>
        <h3>Updates and extras</h3>
        <p>
          Enable update and extra-file scanning in Scan settings and set the folder names to match
          the subdirectories you use. The defaults are <code>updates</code> and <code>extras</code>.
          A game’s available updates and extras can appear separately from its main download.
        </p>
        <AdminLink to="/admin/scan_match">Open scan and match settings</AdminLink>
      </>
    ),
  },
  {
    id: 'email-settings',
    icon: 'mail',
    tone: 'accent',
    title: 'Email and SMTP configuration',
    summary: 'Configure the sender and verify delivery.',
    body: (
      <>
        <p>
          Oneirodex uses email for enabled account and messaging workflows, including verification,
          password resets, and newsletters.
        </p>
        <ol>
          <li>Open Mail &amp; SSO. Enter your SMTP host, port, and sender address.</li>
          <li>
            Choose the transport security and authentication settings specified by your mail
            provider.
          </li>
          <li>
            Save and test delivery. If it fails, check DNS, the server’s outbound access to the
            port, and the provider’s sender and authentication requirements.
          </li>
        </ol>
        <AdminLink to="/admin/smtp_settings">Open Mail &amp; SSO</AdminLink>
      </>
    ),
  },
  {
    id: 'maintenance',
    icon: 'tools',
    tone: 'danger',
    title: 'System maintenance and troubleshooting',
    summary: 'Routine checks and steps for common failures.',
    body: (
      <>
        <h3>Routine maintenance</h3>
        <ul>
          <li>
            Check storage headroom for the database, artwork, and temporary downloads. Verify that
            the libraries still mount after a host restart.
          </li>
          <li>
            Review failed jobs, recent errors, and the Unmatched backlog. Confirm provider
            connectivity before retrying failed matching jobs.
          </li>
          <li>
            Keep backups of the database and writable library data, and periodically check that they
            can be restored.
          </li>
        </ul>
        <h3>When a scan or playback fails</h3>
        <p>
          Start with the scan job’s status and last update, then check the source path, permissions,
          and Operations logs. Confirm that the worker is idle before requeuing a job that may have
          been interrupted by a restart.
        </p>
        <p>
          For playback, check the game format, engine selected for the system, and any required
          firmware. Verify whether the game is offered through browser play or through the desktop
          companion.
        </p>
        <AdminLink to="/admin/ops">Open Operations</AdminLink>
      </>
    ),
  },
]

export function AdminHelpPage() {
  const { hash, key } = useLocation()
  const hashTopic = sections.find(({ id }) => hash === `#${id}`)?.id
  const [activeId, setActiveId] = useState(hashTopic || sections[0].id)
  const [readAll, setReadAll] = useState(false)
  const panelRef = useRef<HTMLDivElement | null>(null)

  // A deep link (`#maintenance`) opens that topic and brings it into view.
  useEffect(() => {
    if (!hashTopic) return
    setReadAll(false)
    setActiveId(hashTopic)
    // The admin shell establishes its scroll container after the first render.
    const frame = requestAnimationFrame(() =>
      panelRef.current?.scrollIntoView?.({ block: 'start' }),
    )
    return () => cancelAnimationFrame(frame)
  }, [hashTopic, key])

  const active = sections.find(({ id }) => id === activeId) || sections[0]
  const shown = readAll ? sections : [active]

  return (
    <Page
      title="Admin help"
      className="od-admin-help od-help"
      actions={
        <Button
          type="button"
          className="od-btn--ghost"
          aria-pressed={readAll}
          aria-controls="od-admin-help-panel"
          onClick={() => setReadAll((value) => !value)}
        >
          {readAll ? 'Show one topic' : 'Expand all'}
        </Button>
      }
    >
      <header className="od-help__hero">
        <span className="od-help__hero-mark" aria-hidden="true">
          <RailIcon name="help" size={26} />
        </span>
        <div className="od-help__hero-copy">
          <h2 className="od-help__hero-title">Oneirodex Administrator Guide</h2>
          <p className="od-help__hero-lede">
            Set up a library, manage access, and troubleshoot your server. Pick a topic and the
            answer opens underneath, or use Expand all to read the whole guide.
          </p>
          <Button size="sm" onClick={openWalkthrough}>
            Take the tour
          </Button>
        </div>
      </header>

      <div className="od-help__cards" role="group" aria-label="Guide topics">
        {sections.map((section) => {
          const selected = !readAll && section.id === active.id
          return (
            <button
              key={section.id}
              type="button"
              data-tone={section.tone}
              className={`od-help__card${selected ? ' is-selected' : ''}`}
              aria-pressed={selected}
              aria-controls="od-admin-help-panel"
              onClick={() => {
                setReadAll(false)
                setActiveId(section.id)
              }}
            >
              <span className="od-help__card-mark" aria-hidden="true">
                <RailIcon name={section.icon} size={18} />
              </span>
              <span className="od-help__card-copy">
                <span className="od-help__card-title">{section.title}</span>
              </span>
            </button>
          )
        })}
      </div>

      <div className="od-help__panel" id="od-admin-help-panel" ref={panelRef}>
        {shown.map((section) => (
          <section
            key={section.id}
            id={section.id}
            data-tone={section.tone}
            className="od-help__section is-open"
            aria-labelledby={`${section.id}-title`}
          >
            <h3 className="od-help__section-head" id={`${section.id}-title`}>
              <span className="od-help__section-mark" aria-hidden="true">
                <RailIcon name={section.icon} size={18} />
              </span>
              <span className="od-help__section-copy">
                <span className="od-help__section-title">{section.title}</span>
                <span className="od-help__section-summary">{section.summary}</span>
              </span>
            </h3>
            <div className="od-admin-help__body">{section.body}</div>
          </section>
        ))}
      </div>

      <p className="od-help__footer">
        For account, playback, and collection questions, open the{' '}
        <a href="/help">member help guide</a>. Oneirodex is a hobby project.{' '}
        <a href="https://ko-fi.com/cephyrixzyth" target="_blank" rel="noopener noreferrer">
          Leave an optional thank-you tip on Ko-fi
        </a>
        .
      </p>
    </Page>
  )
}
