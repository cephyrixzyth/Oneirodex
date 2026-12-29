import { useState } from 'react'

export const comfortModes = ['Standard', 'Seated', 'Close reach'] as const
export type ComfortMode = (typeof comfortModes)[number]
export const graphicsModes = [
  ['low', 'Low (fastest)'],
  ['standard', 'Standard'],
  ['high', 'High (ambient occlusion)'],
] as const
export type GraphicsMode = (typeof graphicsModes)[number][0]

/** Comfort, text size and graphics of the room, kept on this device per member. */
export function useRoomSettings(memberId: string) {
  const storageKey = memberId ? 'od.room.comfort.v1.' + memberId : ''
  const [comfort, setComfort] = useState<ComfortMode>(() => {
    try {
      const value = storageKey && localStorage.getItem(storageKey)
      return comfortModes.find((mode) => mode === value) || 'Standard'
    } catch {
      return 'Standard'
    }
  })
  function chooseComfort(mode: ComfortMode) {
    setComfort(mode)
    try {
      if (storageKey) localStorage.setItem(storageKey, mode)
    } catch {
      /* session only */
    }
  }
  const [largeText, setLargeText] = useState(() => {
    try {
      return Boolean(storageKey && localStorage.getItem(storageKey + '.largeText') === 'true')
    } catch {
      return false
    }
  })
  function chooseText(value: boolean) {
    setLargeText(value)
    try {
      if (storageKey) localStorage.setItem(storageKey + '.largeText', String(value))
    } catch {
      /* session only */
    }
  }
  const [graphics, setGraphics] = useState<GraphicsMode>(() => {
    try {
      const value = storageKey && localStorage.getItem(storageKey + '.graphics')
      return graphicsModes.find(([mode]) => mode === value)?.[0] || 'standard'
    } catch {
      return 'standard'
    }
  })
  function chooseGraphics(mode: GraphicsMode) {
    setGraphics(mode)
    try {
      if (storageKey) localStorage.setItem(storageKey + '.graphics', mode)
    } catch {
      /* session only */
    }
  }
  return { comfort, chooseComfort, largeText, chooseText, graphics, chooseGraphics }
}
