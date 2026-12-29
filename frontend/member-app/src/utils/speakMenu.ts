import { soundSettings } from '@oneirodex/ui'

const PAUSE_MS = 180
let waiting = 0

/**
 * Says a menu entry aloud, when that is on for this device. Moving on before it
 * starts drops it, so holding a direction does not queue up twenty titles.
 */
export function speakMenu(text: string | null | undefined): void {
  if (!('speechSynthesis' in window)) return
  window.clearTimeout(waiting)
  const words = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!soundSettings().speak) return
  window.speechSynthesis.cancel()
  if (!words) return
  waiting = window.setTimeout(() => {
    const spoken = new SpeechSynthesisUtterance(words.slice(0, 200))
    spoken.lang = document.documentElement.lang || navigator.language
    // Menu sounds sit under a voice, so the voice gets a floor.
    spoken.volume = Math.max(0.5, soundSettings().volume)
    window.speechSynthesis.speak(spoken)
  }, PAUSE_MS)
}

/** Stops at once, for leaving the page. */
export function hushMenu(): void {
  window.clearTimeout(waiting)
  if ('speechSynthesis' in window) window.speechSynthesis.cancel()
}

/** What an entry is called: its label for screen readers, else its text. */
export function nameOf(element: HTMLElement): string {
  return element.getAttribute('aria-label') || element.innerText || element.textContent || ''
}
