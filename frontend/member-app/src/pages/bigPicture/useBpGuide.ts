import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  idleShow,
  onSoundSettings,
  setIdleShow,
  setSoundSettings,
  soundSettings,
  SOUND_SETS,
  type IdleShow,
} from '@oneirodex/ui'
import { postChatMessage } from '../../api/chat'
import { fetchSavedFilters, type SavedFilter } from '../../api/savedFilters'
import { fetchFriends } from '../../api/social'
import { fetchWakeDevices, wakeAndWait, type WakeDevice } from '../../api/devices'
import { openDirectMessage } from '../../hooks/socialCompanionApi'
import { playMenuSound } from '../../utils/menuSounds'
import { readReplies } from '../../utils/quickReplies'
import { showToast } from '../../utils/toast'
import type { GuideItem } from './BpOverlays'
import type { BpAction } from './bpTypes'
import {
  BP_ONLY,
  BP_SORTS,
  EVERYTHING,
  isFiltered,
  nextSort,
  viewTitle,
  type BpView,
} from './bpView'

type Page = 'main' | 'view' | 'friends' | 'replies' | 'sound' | 'wake'

const TITLES: Record<Page, string> = {
  main: 'Guide',
  view: 'Sort and filter',
  friends: 'Send a message',
  replies: 'Send a message',
  sound: 'Sound and idle picture',
  wake: 'Turn on',
}
const SOUND_NAMES: Record<string, string> = {
  off: 'Off',
  theme: 'Fits the theme',
  soft: 'Soft',
  glass: 'Glass',
  arcade: 'Arcade',
  wood: 'Wood',
}
const IDLE_NAMES: Record<IdleShow, string> = {
  on: 'Onei in the other rooms',
  art: 'Pictures of my games',
  off: 'Nothing',
}

const after = <T>(list: readonly T[], item: T) => list[(list.indexOf(item) + 1) % list.length]

interface Friend {
  id: number
  name: string
  detail?: string
}

interface FriendRow {
  user?: {
    id?: number
    name?: string
    presence?: { status?: string; game_name?: string | null }
  }
}

function friendsOf(data: { friends?: FriendRow[] }): Friend[] {
  return (data?.friends ?? []).flatMap(({ user }) =>
    user?.id
      ? [
          {
            id: user.id,
            name: user.name || 'Friend',
            detail:
              user.presence?.game_name || (user.presence?.status === 'online' ? 'Online' : ''),
          },
        ]
      : [],
  )
}

/**
 * The Guide's sheets. Each is a list a controller can walk, so sorting,
 * filtering and answering a friend never need a text field. The last sheet of
 * `stack` shows; Back returns to the one before.
 */
export function useBpGuide({
  mainItems,
  onMain,
  view,
  setView,
}: {
  mainItems: GuideItem[]
  /** Returns true to keep the Guide open. */
  onMain: (id: string) => boolean | void
  view: BpView
  setView: (view: BpView) => void
}) {
  const [stack, setStack] = useState<Page[]>([])
  const [index, setIndex] = useState(0)
  const [saved, setSaved] = useState<SavedFilter[]>([])
  const [friends, setFriends] = useState<Friend[] | null>(null)
  const [devices, setDevices] = useState<WakeDevice[] | null>(null)
  const [friend, setFriend] = useState<Friend | null>(null)
  const [idle, setIdle] = useState(idleShow)
  const sound = useSyncExternalStore(onSoundSettings, soundSettings)
  const page = stack[stack.length - 1]

  useEffect(() => {
    const controller = new AbortController()
    if (page === 'view') fetchSavedFilters(controller.signal).then(setSaved, () => {})
    if (page === 'wake') {
      fetchWakeDevices({ signal: controller.signal }).then(setDevices, () => setDevices([]))
    }
    if (page === 'friends') {
      fetchFriends({ signal: controller.signal }).then(
        (data) => setFriends(friendsOf(data)),
        () => setFriends([]),
      )
    }
    return () => controller.abort()
  }, [page])

  const items: GuideItem[] = (() => {
    switch (page) {
      case 'view':
        return [
          { id: 'sort', label: 'Order', detail: BP_SORTS.find((s) => s.id === view.sort)?.label },
          ...BP_ONLY.map(({ id, label }) => ({
            id: `only:${id}`,
            label,
            checked: view.only.includes(id),
          })),
          ...saved.map((filter) => ({
            id: `saved:${filter.id}`,
            label: filter.name,
            detail: 'Saved filter',
            checked: view.saved?.id === filter.id,
          })),
          ...(isFiltered(view) || view.sort ? [{ id: 'clear', label: 'Show everything' }] : []),
          { id: 'done', label: 'Done' },
        ]
      case 'friends':
        return friends?.length
          ? friends.map(({ id, name, detail }) => ({ id: `friend:${id}`, label: name, detail }))
          : [{ id: 'done', label: friends ? 'No friends added yet' : 'Loading…' }]
      case 'replies':
        return readReplies().map((reply) => ({ id: `reply:${reply}`, label: reply }))
      case 'sound':
        return [
          { id: 'menu', label: 'Menu sounds', detail: SOUND_NAMES[sound.menu] },
          { id: 'music', label: 'Music of the game in focus', checked: sound.gameMusic },
          ...('speechSynthesis' in window
            ? [{ id: 'speak', label: 'Say names aloud', checked: sound.speak }]
            : []),
          { id: 'louder', label: 'How loud', detail: `${Math.round(sound.volume * 100)}%` },
          { id: 'idle', label: 'When nobody is here', detail: IDLE_NAMES[idle] },
          { id: 'done', label: 'Done' },
        ]
      case 'wake':
        return devices?.length
          ? devices.map(({ id, name }) => ({ id: `wake:${id}`, label: name }))
          : [{ id: 'done', label: devices ? 'An admin has not listed a device' : 'Loading…' }]
      default:
        return mainItems
    }
  })()

  const close = () => setStack([])
  const show = (next: Page) => {
    playMenuSound('open')
    setIndex(0)
    setStack((pages) => [...pages, next])
  }
  const back = () => {
    playMenuSound('back')
    setIndex(0)
    setStack((pages) => pages.slice(0, -1))
  }

  const send = async (text: string) => {
    if (!friend) return
    close()
    try {
      const room = await openDirectMessage({ userId: friend.id })
      const result = await postChatMessage(room.channel?.id ?? room.id, { body: text })
      if (result.error) throw new Error(result.error)
      showToast(`Sent to ${friend.name}: ${text}`, 'success')
    } catch (error: unknown) {
      showToast(error instanceof Error ? error.message : 'Could not send that.', 'error')
    }
  }

  const wake = async (device: WakeDevice) => {
    close()
    showToast(`Turning on ${device.name}…`, 'info')
    try {
      const on = await wakeAndWait(device)
      if (on) showToast(`${device.name} is on`, 'success')
      else if (on === false) showToast(`${device.name} has not answered`, 'error')
    } catch (error: unknown) {
      showToast(error instanceof Error ? error.message : 'Could not turn it on.', 'error')
    }
  }

  const pick = (id: string) => {
    const [kind, value = ''] = [id.split(':')[0], id.slice(id.indexOf(':') + 1)]
    if (id === 'done') return back()
    if (page === 'main') {
      if (id === 'view' || id === 'friends' || id === 'sound' || id === 'wake') return show(id)
      playMenuSound('select')
      if (!onMain(id)) close()
      return
    }
    playMenuSound('select')
    if (id === 'sort') setView({ ...view, sort: nextSort(view.sort) })
    else if (id === 'clear') {
      setIndex(0)
      setView(EVERYTHING)
    } else if (kind === 'only') {
      const only = BP_ONLY.map((entry) => entry.id).filter((entry) =>
        entry === value ? !view.only.includes(entry) : view.only.includes(entry),
      )
      setView({ ...view, only })
    } else if (kind === 'saved') {
      const filter = saved.find((entry) => String(entry.id) === value)
      const off = !filter || view.saved?.id === filter.id
      setView({
        ...view,
        saved: off ? null : { id: filter.id, name: filter.name, tree: filter.tree },
      })
    } else if (kind === 'friend') {
      setFriend(friends?.find((entry) => String(entry.id) === value) ?? null)
      show('replies')
    } else if (kind === 'reply') void send(value)
    else if (kind === 'wake') {
      const device = devices?.find((entry) => entry.id === value)
      if (device) void wake(device)
    } else if (id === 'menu') {
      setSoundSettings({ menu: after(['off', ...SOUND_SETS] as const, sound.menu) })
      playMenuSound('open')
    } else if (id === 'music') setSoundSettings({ gameMusic: !sound.gameMusic })
    else if (id === 'speak') setSoundSettings({ speak: !sound.speak })
    else if (id === 'louder') {
      setSoundSettings({ volume: sound.volume >= 1 ? 0.2 : Math.round(sound.volume * 5 + 1) / 5 })
      playMenuSound('open')
    } else if (id === 'idle') {
      const next = after(['on', 'art', 'off'] as const, idle)
      setIdle(next)
      setIdleShow(next)
    }
  }

  /** A press while a sheet is open. */
  const act = (action: BpAction) => {
    if (action === 'up' || action === 'down') {
      playMenuSound('move')
      setIndex((i) => Math.min(items.length - 1, Math.max(0, i + (action === 'up' ? -1 : 1))))
    } else if (action === 'confirm') pick(items[Math.min(index, items.length - 1)].id)
    else if (action === 'back') back()
    else if (action === 'guide' || action === 'filter') {
      playMenuSound('back')
      close()
    }
  }

  return {
    open: page !== undefined,
    title: page ? TITLES[page] : '',
    subtitle:
      page === 'view'
        ? viewTitle(view) || 'Everything'
        : page === 'replies'
          ? `To ${friend?.name}`
          : page === 'friends'
            ? 'Ready-made replies, no typing'
            : '',
    items,
    index: Math.min(index, items.length - 1),
    show,
    act,
    pick,
  }
}
