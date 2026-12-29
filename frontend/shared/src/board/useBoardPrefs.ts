import { useCallback, useState } from 'react'
import { loadIdSet, saveIdSet } from './panelLayout.js'

/** Which panels are hidden, when the page keeps that itself (Discover: on the account). */
export interface HiddenPanels {
  ids: string[]
  set: (ids: string[]) => void
}

export type BoardPreferences = Record<'pinned' | 'hidden' | 'stack' | 'collapsed', string[]>

/**
 * Per-board widget preferences: which widgets are pinned (locked in place) and
 * which are hidden. Stored beside the layout under `<key>:pinned` / `<key>:hidden`.
 * `defaultHidden` seeds the hidden set until the admin has made a choice, which
 * is how optional widgets stay off the board until they are added.
 */
export function useBoardPrefs(
  layoutKey: string,
  defaultHidden: readonly string[] = [],
  external: HiddenPanels | null = null,
) {
  const pinnedKey = `${layoutKey}:pinned`
  const hiddenKey = `${layoutKey}:hidden`
  const stackKey = `${layoutKey}:stack`
  const collapsedKey = `${layoutKey}:collapsed`
  const [collapsed, setCollapsed] = useState<string[]>(() => loadIdSet(collapsedKey) ?? [])
  const [stack, setStack] = useState<string[]>(() => loadIdSet(stackKey) ?? [])
  const [pinned, setPinned] = useState<string[]>(() => loadIdSet(pinnedKey) ?? [])
  const [ownHidden, setHidden] = useState<string[]>(
    () => loadIdSet(hiddenKey) ?? [...defaultHidden],
  )

  const hidden = external?.ids ?? ownHidden

  const quietKey = `${layoutKey}:quiet`
  const [quiet, setQuietState] = useState(() => loadIdSet(quietKey)?.includes('on') ?? false)
  const setQuiet = useCallback(
    (on: boolean) => {
      setQuietState(on)
      saveIdSet(quietKey, on ? ['on'] : [])
    },
    [quietKey],
  )

  const togglePin = useCallback(
    (id: string) => {
      setPinned((prev) => {
        const next = prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]
        saveIdSet(pinnedKey, next)
        return next
      })
    },
    [pinnedKey],
  )

  const setHiddenIds = useCallback(
    (updater: (prev: string[]) => string[]) => {
      if (external) {
        external.set(updater(external.ids))
        return
      }
      setHidden((prev) => {
        const next = updater(prev)
        saveIdSet(hiddenKey, next)
        return next
      })
    },
    [hiddenKey, external],
  )

  const hide = useCallback(
    (id: string) => setHiddenIds((prev) => (prev.includes(id) ? prev : [...prev, id])),
    [setHiddenIds],
  )
  const show = useCallback(
    (id: string) => setHiddenIds((prev) => prev.filter((v) => v !== id)),
    [setHiddenIds],
  )

  const reset = useCallback(() => {
    setCollapsed([])
    setPinned([])
    setStack([])
    setHidden([...defaultHidden])
    try {
      window.localStorage?.removeItem(pinnedKey)
      window.localStorage?.removeItem(hiddenKey)
      window.localStorage?.removeItem(stackKey)
      window.localStorage?.removeItem(collapsedKey)
    } catch {
      /* private mode */
    }
  }, [defaultHidden, pinnedKey, hiddenKey, stackKey, collapsedKey])

  const orderStack = useCallback(
    (ids: string[]) => {
      setStack(ids)
      saveIdSet(stackKey, ids)
    },
    [stackKey],
  )

  const unfold = useCallback(
    (id: string) =>
      setCollapsed((previous) => {
        if (!previous.includes(id)) return previous
        const next = previous.filter((value) => value !== id)
        saveIdSet(collapsedKey, next)
        return next
      }),
    [collapsedKey],
  )

  const toggleCollapse = (id: string) => {
    setCollapsed((previous) => {
      const next = previous.includes(id)
        ? previous.filter((value) => value !== id)
        : [...previous, id]
      saveIdSet(collapsedKey, next)
      return next
    })
  }

  const restore = (preferences: BoardPreferences) => {
    setHiddenIds(() => preferences.hidden)
    setPinned(preferences.pinned)
    setStack(preferences.stack)
    setCollapsed(preferences.collapsed)
    saveIdSet(pinnedKey, preferences.pinned)
    saveIdSet(stackKey, preferences.stack)
    saveIdSet(collapsedKey, preferences.collapsed)
  }

  return {
    pinned,
    hidden,
    togglePin,
    hide,
    show,
    reset,
    restore,
    stack,
    orderStack,
    collapsed,
    toggleCollapse,
    unfold,
    quiet,
    setQuiet,
  }
}
