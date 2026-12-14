import { CULTURE_LINES } from './culture.js'
import { GAME_LINES } from './games.js'
import { HISTORY_LINES } from './history.js'
import { JOKE_LINES } from './jokes.js'
import { SECRET_LINES } from './secrets.js'
import { STATUS_LINES } from './status.js'

/**
 * Every loading-screen line, de-duplicated. Add new lines to the file for
 * their kind; keep each one true, short and readable in a few seconds.
 */
export const LOADING_TRIVIA: readonly string[] = [
  ...new Set(
    [
      ...HISTORY_LINES,
      ...GAME_LINES,
      ...SECRET_LINES,
      ...JOKE_LINES,
      ...CULTURE_LINES,
      ...STATUS_LINES,
    ]
      .map((line) => line.trim())
      .filter(Boolean),
  ),
]
