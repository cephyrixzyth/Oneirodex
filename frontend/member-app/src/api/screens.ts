import { deleteJson, getJson, postJson } from './client'

export type ScreenKind = 'overlay' | 'marquee' | 'panel'

/** A page of what this member plays now, for a screen that cannot sign in. */
export interface Screen {
  id: number
  kind: ScreenKind
  token_hint: string
  last_read_at: string | null
}

export const fetchScreens = async ({ signal }: { signal?: AbortSignal } = {}): Promise<Screen[]> =>
  (await getJson('/api/me/screens', { signal, label: 'Screens' })).screens

/** The server shows the token once. */
export const createScreen = (kind: ScreenKind): Promise<{ screen: Screen; token: string }> =>
  postJson('/api/me/screens', { kind })

export const removeScreen = (id: number): Promise<unknown> => deleteJson(`/api/me/feeds/${id}`)
