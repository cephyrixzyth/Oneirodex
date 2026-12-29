import { deleteJson, getJson, postJson } from './client'

export interface SheetRow {
  row: number
  title: string
  system?: string | null
  why?: string | null
  /** Cells of the row that could not be read. They are left empty. */
  unread?: string[]
  result?: 'add' | 'skip'
  game_uuid?: string | null
}

export interface ShelfSheet {
  total: number
  adding: number
  in_library: number
  skipping: number
  unread: number
  ignored: string[]
  rows: SheetRow[]
}

export type TimeUnit = 'hours' | 'minutes' | 'seconds'

export interface PlaytimeSheet {
  total: number
  changed: number
  seconds: number
  skipping: number
  unit: TimeUnit | null
  /** The file has bare numbers and does not say what they count. */
  needs_unit: boolean
  games: {
    game_uuid: string
    title: string
    system: string
    seconds: number
    before: number
  }[]
  skipped: SheetRow[]
}

/** What the sheet would add, or with `apply` the adding itself. */
export const importShelf = (csv: string, apply: boolean): Promise<ShelfSheet> =>
  postJson('/api/me/shelf/import', { csv, apply })

export const importPlaytime = (
  csv: string,
  apply: boolean,
  unit: TimeUnit | null,
): Promise<PlaytimeSheet> => postJson('/api/me/playtime/import', { csv, apply, unit })

export const fetchImportedPlaytime = ({ signal }: { signal?: AbortSignal } = {}): Promise<{
  games: number
  seconds: number
}> => getJson('/api/me/playtime/import', { signal, label: 'Imported play time' })

export const removeImportedPlaytime = (): Promise<{ removed: number }> =>
  deleteJson('/api/me/playtime/import')
