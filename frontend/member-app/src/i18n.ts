import { t as translate } from '@oneirodex/ui'

/**
 * The library page's friendlier wording, by the plain message it stands for.
 * Translations live in `oneirodex/locales`, like every other text.
 */
const WORDING: Record<string, string> = {
  'No libraries found. Add a library to get started.':
    'No libraries yet. Add one and Oneirodex starts filling the shelves.',
  'No libraries are available.': "Nothing here yet — an admin hasn't added a library.",
  'No games found in your libraries.':
    "Shelves are up but empty. Nothing's turned up in a scan yet.",
  // A scan *did* finish and matched nothing. Plain voice, not playful: this
  // is a thing that went wrong and the operator has to act on it.
  'A scan finished without matching anything.':
    'A scan finished and matched nothing. Check the scan paths point at game folders.',
  'A scan finished without matching anything. {count} folders are waiting in Unmatched.':
    'A scan finished and matched nothing. {count} folders are waiting in Unmatched.',
  'No games match the current filters.':
    'Nothing made it through those filters. Loosen one and try again.',
  'Unable to load games.': "Couldn't load your catalog. Give it another go.",
  'Unable to refresh games.': "Couldn't refresh. You're still seeing the last good load.",
  'Unable to load filter options.':
    "Couldn't load the filters. You can still browse everything below.",
  Library: 'Library',
  'Game Catalog': 'Game Catalog',
  'Library filters': 'Game Catalog filters',
  'Library selection actions': 'Game Catalog selection actions',
  'Library platform': 'System / console',
  'System / console': 'System / console',
  'IGDB platform': 'Catalog platform',
  'Catalog platform': 'Catalog platform',
  Genre: 'Genre',
  Theme: 'Theme',
  'Game mode': 'Game mode',
  'Player perspective': 'Player perspective',
  'All Libraries': 'All libraries',
  'All Library Platforms': 'All systems',
  'All systems': 'All systems',
  'All IGDB Platforms': 'All catalog platforms',
  'All catalog platforms': 'All catalog platforms',
  Installed: 'Installed',
  Companion: 'Companion',
  'All games': 'All games',
  'Installed only': 'Installed only',
  'Companion installed': 'Companion installed',
  'All Genres': 'All genres',
  'All Themes': 'All themes',
  'All Game Modes': 'All game modes',
  'All Perspectives': 'All perspectives',
  Rating: 'Rating',
  'Sort by': 'Sort by',
  'Sort order': 'Sort order',
  Name: 'Name',
  'Date Released': 'Date released',
  'Date Added': 'Date added',
  Filesize: 'File size',
  Ascending: 'Ascending',
  Descending: 'Descending',
  Apply: 'Apply',
  Clear: 'Clear filters',
  Retry: 'Retry',
  'Per page': 'Per page',
  First: 'First',
  'Jump to letter': 'Jump to letter',
  'Numbers and symbols': 'Numbers and symbols',
  Previous: 'Previous',
  Next: 'Next',
  Last: 'Last',
  'Page {page} of {pages}': 'Page {page} of {pages}',
  Layout: 'Layout',
  Tile: 'Tile',
  Rows: 'Rows',
  Grid: 'Grid',
  // LIB-02 ownership filters and first-run prompt
  Ownership: 'Ownership',
  'Show games by ownership': 'Show games by ownership',
  'Ignore store ownership': 'Ignore store ownership',
  Owned: 'Owned',
  'Recorded as owned in your linked stores or imports':
    'Recorded as owned in your linked stores or imports',
  'Not recorded': 'Not recorded',
  'No linked store or import lists it. This is not proof you do not own it.':
    'No linked store or import lists it. This is not proof you do not own it.',
  Stores: 'Stores',
  'Match stores': 'Match stores',
  'In any selected store': 'In any selected store',
  'In every selected store': 'In every selected store',
  'Games no selected store has recorded. Not proof you do not own them.':
    'Games no selected store has recorded. Not proof you do not own them.',
  'Games no linked store or import has recorded. Not proof you do not own them.':
    'Games no linked store or import has recorded. Not proof you do not own them.',
  'Store setup': 'Store setup',
  'Link your game stores or import a list, and the library will mark what you already own.':
    'Link your game stores or import a list, and the library will mark what you already own.',
  'Set up stores': 'Set up stores',
  'Not now': 'Not now',
}

export function createTranslator() {
  return function t(key: string, vars: Record<string, unknown> = {}) {
    let text = translate(WORDING[key] || key)
    Object.entries(vars).forEach(([name, value]) => {
      text = text.replace(`{${name}}`, String(value))
    })
    return text
  }
}
