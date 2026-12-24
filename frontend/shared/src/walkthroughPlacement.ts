/** Where the walkthrough card sits relative to the control it describes. */

export interface Box {
  left: number
  top: number
  width: number
  height: number
}

const GAP = 16
const EDGE = 12

/**
 * Beside the target if it fits (right, left, below, above), otherwise at
 * whichever end of the screen covers less of it. No target centres the card.
 */
export function placeCard(
  target: Box | null,
  card: { width: number; height: number },
  view: { width: number; height: number },
): { left: number; top: number } {
  const clamp = (value: number, size: number, limit: number) =>
    Math.max(EDGE, Math.min(value, limit - size - EDGE))
  const centreX = (view.width - card.width) / 2
  if (!target) {
    return {
      left: clamp(centreX, card.width, view.width),
      top: clamp((view.height - card.height) / 2, card.height, view.height),
    }
  }
  const right = target.left + target.width
  const bottom = target.top + target.height
  const besideTop = clamp(target.top, card.height, view.height)
  const alignedLeft = clamp(target.left, card.width, view.width)

  if (right + GAP + card.width + EDGE <= view.width) return { left: right + GAP, top: besideTop }
  if (target.left - GAP - card.width >= EDGE)
    return { left: target.left - GAP - card.width, top: besideTop }
  if (bottom + GAP + card.height + EDGE <= view.height)
    return { left: alignedLeft, top: bottom + GAP }
  if (target.top - GAP - card.height >= EDGE)
    return { left: alignedLeft, top: target.top - GAP - card.height }
  const targetIsLow = target.top + target.height / 2 > view.height / 2
  return {
    left: clamp(centreX, card.width, view.width),
    top: targetIsLow ? EDGE : clamp(view.height, card.height, view.height),
  }
}
