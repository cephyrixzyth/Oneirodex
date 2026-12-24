import { useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useShellConfig, useViewer, Walkthrough, type WalkthroughStep } from '@oneirodex/ui'

const railItem = (id: string) => `#od-primary-navigation [data-rail-item="${id}"]`

/** The member tour, minus anything this server has switched off. */
export function memberWalkthroughSteps({
  isAdmin = false,
  showHelp = false,
}: { isAdmin?: boolean; showHelp?: boolean } = {}): WalkthroughStep[] {
  return [
    {
      section: 'Browse',
      title: 'Discover',
      body: 'Your home page. Shelves suggest what to play next, what is new here and what is popular with everyone else. Click the row count in the top bar to pin the shelves you like and hide the rest.',
      to: '/discover',
    },
    {
      section: 'Browse',
      title: 'Game Catalog',
      body: 'Every game on this server. Open a cover for screenshots, versions, saves and the Play and Download buttons. The heart on a cover saves it to Favorites.',
      to: '/library',
    },
    {
      section: 'Browse',
      title: 'Filters',
      body: 'Narrow the catalog by system, genre, rating and more. The controls in the middle of the bar switch between kinds of titles and between the Tile, Rows and Grid layouts.',
      to: '/library',
      target: '#od-topbar-lead button',
    },
    {
      section: 'Browse',
      title: 'Systems',
      body: 'The same library, sorted by console or PC. Each system shows whether its games play in the browser or need the companion app.',
      to: '/systems',
    },
    {
      section: 'Browse',
      title: 'Downloads',
      body: 'When you download a game, the server packs it first. Follow the progress here and fetch the file when it is ready.',
      to: '/downloads',
    },
    {
      section: 'Your library',
      title: 'Collections',
      body: 'Make your own shelves, such as games for a party or a series in order, and see the ones other members share.',
      to: '/collections',
    },
    {
      section: 'Your library',
      title: 'Wishlist',
      body: 'Missing something? Request it here and the people who run the library will see it.',
      to: '/wishlist',
    },
    {
      section: 'Your library',
      title: 'Games you own elsewhere',
      body: 'Link stores such as Steam or GOG, or import a list, and the library marks what you already own. Nothing is bought, downloaded or installed.',
      to: '/ownership',
    },
    {
      section: 'Play',
      title: 'Ways to Play',
      body: 'Some games run right in the browser, some start through the companion app on your computer, and some are only listed. This page sorts them for you.',
      to: '/ways-to-play',
    },
    {
      section: 'Play',
      title: 'Big Picture',
      body: 'A full-screen view made for a TV and a controller. Open it from here whenever you are on the couch.',
      target: railItem('big-picture'),
    },
    {
      section: 'Play',
      title: 'Backlog',
      body: 'Games you own and never started, shortest first. Playtime, Tier list and Year in review nearby keep track of what you have played.',
      to: '/backlog',
    },
    {
      section: 'Social',
      title: 'Friends and chat',
      body: 'Friends shows who is around and lets you invite them to play. Chat, just below it, has rooms, direct messages and voice.',
      target: railItem('friends'),
    },
    {
      section: 'Your account',
      title: 'Make it yours',
      body: 'Open your account menu to change the theme, cover size and language in Preferences, edit your profile, or search everything. This tour is in there too.',
      target: '.od-topbar__account',
    },
    {
      title: 'That’s everything',
      body: [
        showHelp
          ? 'Help has a short answer for every part of the app, and Report sends a problem to whoever runs this server.'
          : 'Report, in the menu, sends a problem to whoever runs this server.',
        isAdmin ? 'You run this server, so there is a second tour for the admin side.' : '',
      ]
        .filter(Boolean)
        .join(' '),
      to: '/discover',
      target: railItem(showHelp ? 'help' : 'report'),
    },
  ]
}

export function MemberWalkthrough() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const { isAdmin } = useViewer()
  const { showHelp } = useShellConfig()
  const steps = useMemo(
    () => memberWalkthroughSteps({ isAdmin, showHelp: Boolean(showHelp) }),
    [isAdmin, showHelp],
  )
  return (
    <Walkthrough
      id="member"
      welcome={{
        title: 'Welcome to Oneirodex',
        body: 'Want a quick look around? The tour opens each part of the app and explains what it is for. You can skip it now, or stop at any point.',
      }}
      steps={steps}
      location={pathname + search}
      navigate={navigate}
      onward={
        isAdmin ? { href: '/admin/dashboard?tour=1', label: 'Take the admin tour' } : undefined
      }
    />
  )
}
