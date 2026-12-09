export type Choice = { id: number; name: string }
export type Options = {
  libraries: Array<{ uuid: string; name: string; platform_name: string }>
  taxonomies: Record<string, Choice[]>
  categories: Array<{ value: string; label: string }>
  statuses: Array<{ value: string; label: string }>
  file_extensions: string[]
}
export type Candidate = Record<string, any> & { id: number; name: string }

export const TAXONOMIES = [
  ['genres', 'Genres', 'genre_ids'],
  ['game_modes', 'Game modes', 'game_mode_ids'],
  ['themes', 'Themes', 'theme_ids'],
  ['platforms', 'Platforms', 'platform_ids'],
  ['player_perspectives', 'Player perspectives', 'player_perspective_ids'],
] as const

/** Non-IGDB sources the manual identify page can search by name. */
export const METADATA_SOURCES = ['steam', 'gog', 'meta_quest', 'rawg', 'mobygames', 'thegamesdb']

export function providerName(source: string) {
  const names: Record<string, string> = {
    steam: 'Steam',
    gog: 'GOG',
    meta_quest: 'Meta Quest',
    rawg: 'RAWG',
    mobygames: 'MobyGames',
    thegamesdb: 'TheGamesDB',
  }
  return names[source.toLowerCase()] || source
}
