import type { Finish, Glass, Marquee, Panel, Picture, Shape, Style } from '../api/arcade'

/** What the choices for a cabinet are called. */
export const SHAPE_LABELS: Record<Shape, string> = {
  upright: 'Upright',
  vertical: 'Upright, tall screen',
  cocktail: 'Table, looked at from above',
  dome: 'Dome, a screen that curves around you',
  wide: 'Three screens side by side',
}
export const STYLE_LABELS: Record<Style, string> = {
  plain: 'Plain',
  stripes: 'Racing stripes',
  burst: 'Sunburst',
  grid: 'Horizon grid',
  waves: 'Waves',
  stars: 'Stars',
  checks: 'Checkers',
  bolts: 'Lightning',
}
export const FINISH_LABELS: Record<Finish, string> = {
  painted: 'Painted',
  wood: 'Wood',
  metal: 'Brushed metal',
  worn: 'Worn and scratched',
}
export const GLASS_LABELS: Record<Glass, string> = {
  clear: 'Clear glass',
  scratched: 'Scratched glass',
  none: 'No glass',
}
export const MARQUEE_LABELS: Record<Marquee, string> = {
  tube: 'Fluorescent tube',
  bulbs: 'Running bulbs',
  neon: 'Neon',
  tired: 'Tube that is giving up',
  off: 'Switched off',
}
export const PICTURE_LABELS: Record<Picture, string> = {
  clean: 'Sharp',
  tube: 'Tube with lines',
  mask: 'Tube with a dot mask',
  lcd: 'LCD',
  worn: 'Worn tube',
  projector: 'Projector',
}
export const PANEL_LABELS: Record<Panel, string> = {
  six: 'Stick and six buttons',
  four: 'Stick and four buttons',
  two: 'Stick and two buttons',
  one: 'Stick and one button',
  twin: 'Two sticks',
}
