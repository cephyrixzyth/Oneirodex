import type { Look } from '../api/arcade'

/** How a room is painted and lit. All of it is drawn from these values. */
export interface RoomLook {
  label: string
  haze: string
  wall: string
  ceiling: string
  carpet: string
  shapes: string[]
  /** The two neon colours. */
  neon: [string, string]
  panels: string
  sky: string
  ground: string
  /** Strength of the light from everywhere, and of the lamps. */
  ambient: number
  lamps: number
  carpetKind: 'shapes' | 'stars' | 'tiles' | 'waves'
}

export const ROOM_LOOKS: Record<Look, RoomLook> = {
  neon: {
    label: 'Neon',
    haze: '#07070d',
    wall: '#191a33',
    ceiling: '#0b0c14',
    carpet: '#12102a',
    shapes: ['#e0409a', '#2fb7d8', '#f0b429', '#7c4dff', '#3ecf7a'],
    neon: ['#ff3fa4', '#22c3ff'],
    panels: '#8f7bff',
    sky: '#6a63c9',
    ground: '#2a1638',
    ambient: 1.5,
    lamps: 9,
    carpetKind: 'shapes',
  },
  midnight: {
    label: 'Midnight, only the screens',
    haze: '#020204',
    wall: '#0d0d16',
    ceiling: '#050508',
    carpet: '#0a0a12',
    shapes: ['#23233a', '#1c2a3f', '#2d2340'],
    neon: ['#3d2f8f', '#1e4f7a'],
    panels: '#2b2b55',
    sky: '#33335a',
    ground: '#0e0a18',
    ambient: 0.7,
    lamps: 2.2,
    carpetKind: 'shapes',
  },
  ocean: {
    label: 'Under the sea',
    haze: '#020b12',
    wall: '#0c3346',
    ceiling: '#06202d',
    carpet: '#0a3a4a',
    shapes: ['#1fa3b8', '#5fe0d0', '#0f6f8f'],
    neon: ['#3fffe0', '#2f8bff'],
    panels: '#7fe9ff',
    sky: '#5fb8d8',
    ground: '#06303a',
    ambient: 1.6,
    lamps: 8,
    carpetKind: 'waves',
  },
  sunset: {
    label: 'Sunset drive',
    haze: '#12060f',
    wall: '#4a1d3f',
    ceiling: '#1d0c1c',
    carpet: '#2b1030',
    shapes: ['#ff7a3c', '#ff4f7b', '#ffd166'],
    neon: ['#ff8a3c', '#ff4fd0'],
    panels: '#ffb37a',
    sky: '#e08a7a',
    ground: '#3a1030',
    ambient: 1.4,
    lamps: 9,
    carpetKind: 'waves',
  },
  classic: {
    label: 'Classic, wood and warm lamps',
    haze: '#0c0805',
    wall: '#5a3a22',
    ceiling: '#2a1c12',
    carpet: '#5a1220',
    shapes: ['#c8963c', '#8a2030', '#e0c080'],
    neon: ['#ffb54a', '#ff7a2a'],
    panels: '#ffe0b0',
    sky: '#ffd9a8',
    ground: '#4a2a18',
    ambient: 1.9,
    lamps: 8,
    carpetKind: 'tiles',
  },
  space: {
    label: 'Space station',
    haze: '#02030a',
    wall: '#2a3144',
    ceiling: '#10131f',
    carpet: '#05060f',
    shapes: ['#ffffff', '#9fc4ff', '#ffe6b0'],
    neon: ['#7dff8a', '#b58cff'],
    panels: '#dfe8ff',
    sky: '#a8b8e0',
    ground: '#10121f',
    ambient: 1.5,
    lamps: 7,
    carpetKind: 'stars',
  },
  home: {
    label: 'At home',
    haze: '#0d0a0c',
    wall: '#6b5a72',
    ceiling: '#3a3440',
    carpet: '#4a3a52',
    shapes: ['#6a5578', '#3e3146', '#7d6a4a'],
    neon: ['#ffb36a', '#9a7cff'],
    panels: '#ffe2bd',
    sky: '#ffe6cc',
    ground: '#4a3a3a',
    ambient: 1.7,
    lamps: 6,
    carpetKind: 'waves',
  },
}
