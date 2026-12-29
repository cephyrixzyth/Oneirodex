/** Shared shapes for the ten-foot Big Picture shell. */

export type BpGame = LooseProps & {
  uuid: string
  name?: string
  cover_url?: string | null
  play_url?: string | null
  demo_url?: string | null
  library_platform?: string | null
}

export type BpSystem = {
  key: string
  name: string
  count: number
  completion: number | null
}

export type BpRowKind = 'large' | 'tall' | 'system'

export interface BpRow {
  id: string
  title: string
  subtitle?: string
  kind: BpRowKind
  games: BpGame[]
  systems?: BpSystem[]
  /** Next browse page for rows that page in, 0 when there is no more. */
  nextPage?: number
}

export type BpTab = 'home' | 'systems' | 'discover' | 'search'

export const BP_TABS: Array<{ id: BpTab; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'systems', label: 'Systems' },
  { id: 'discover', label: 'Discover' },
  { id: 'search', label: 'Search' },
]

/** Everything a pad press or a key can ask the shell to do. */
export type BpAction =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'confirm'
  | 'back'
  | 'download'
  | 'friends'
  | 'guide'
  | 'filter'
  | 'controls'
  | 'prevTab'
  | 'nextTab'
  | 'prevLetter'
  | 'nextLetter'
  | 'first'
  | 'last'
