import { useEffect, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AdminLink } from '../components/AdminLink'
import { Page } from '../components/Page'
import './adminHelp.css'

const sections: { id: string; title: string; summary: string; body: ReactNode }[] = [
  {
    id: 'quick-start',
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
  useEffect(() => {
    if (!sections.some(({ id }) => hash === `#${id}`)) return
    const topic = document.getElementById(hash.slice(1))
    if (!(topic instanceof HTMLDetailsElement)) return
    topic.open = true
    topic.querySelector('summary')?.focus({ preventScroll: true })
    // The admin shell establishes its scroll container after the first render.
    const frame = requestAnimationFrame(() => topic.scrollIntoView?.({ block: 'start' }))
    return () => cancelAnimationFrame(frame)
  }, [hash, key])

  return (
    <Page title="Admin help" className="od-admin-help">
      <header>
        <h2>Oneirodex Administrator Guide</h2>
        <p className="od-admin-lede">
          Set up a library, manage access, and troubleshoot your Oneirodex server.
        </p>
      </header>
      <nav className="od-admin-help__topics" aria-label="Guide topics">
        {sections.map(({ id, title }) => (
          <Link to={`#${id}`} key={id} preventScrollReset>
            {title}
          </Link>
        ))}
      </nav>
      <div className="od-admin-help__sections">
        {sections.map(({ id, title, summary, body }, index) => (
          <details key={id} id={id} open={index < 3 || hash === `#${id}`}>
            <summary>
              <span>{title}</span>
              <small>{summary}</small>
            </summary>
            <div className="od-admin-help__body">{body}</div>
          </details>
        ))}
      </div>
      <p className="od-admin-lede">
        For account, playback, and collection questions, open the{' '}
        <a href="/help">member help guide</a>.
      </p>
      <p className="od-admin-lede">
        Oneirodex is a hobby project.{' '}
        <a href="https://ko-fi.com/cephyrixzyth" target="_blank" rel="noopener noreferrer">
          Leave an optional thank-you tip on Ko-fi
        </a>
        .
      </p>
    </Page>
  )
}
