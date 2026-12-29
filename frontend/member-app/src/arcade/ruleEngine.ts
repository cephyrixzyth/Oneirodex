import type { ArcadeRule } from '../api/arcade'

export interface Mood {
  /** Lamps and neon take this colour; null keeps the room's own. */
  color: string | null
  /** 1 is as usual. */
  strength: number
}
export const CALM_MOOD: Mood = { color: null, strength: 1 }

interface Effects {
  sound: (file: number) => void
  music: (file: number) => void
  say: (text: string) => void
}
type Happens = Exclude<ArcadeRule['when'], 'time'>

/** Lets a room answer to what happens in it, as its owner wrote down. */
export function createRules(effects: Effects) {
  let rules: ArcadeRule[] = []
  let light: { rule: ArcadeRule; from: number; until: number } | null = null
  let minute = ''
  function run(rule: ArcadeRule, now: number) {
    if (rule.do === 'sound' && rule.file) effects.sound(rule.file)
    else if (rule.do === 'music' && rule.file) effects.music(rule.file)
    else if (rule.do === 'say' && rule.text) effects.say(rule.text)
    else
      light = {
        rule,
        from: now,
        until: rule.seconds ? now + rule.seconds * 1000 : Infinity,
      }
  }
  return {
    /** Another room, with rules of its own. */
    set(next: ArcadeRule[]) {
      rules = next
      light = null
      minute = ''
    },
    happens(what: Happens, now: number, spot?: number) {
      for (const rule of rules)
        if (rule.when === what && (rule.spot === undefined || rule.spot === spot)) run(rule, now)
    },
    /** How the light is right now. */
    tick(now: number, clock: Date, calm: boolean): Mood {
      const time = `${String(clock.getHours()).padStart(2, '0')}:${String(clock.getMinutes()).padStart(2, '0')}`
      if (time !== minute) {
        // Whoever comes in at half past six has not missed it, but later is too late.
        minute = time
        for (const rule of rules) if (rule.when === 'time' && rule.at === time) run(rule, now)
      }
      if (light && now >= light.until) light = null
      if (!light) return CALM_MOOD
      const { rule, from } = light
      if (rule.do === 'dark') return { color: null, strength: 0.12 }
      // Never faster than about once a second: quicker flashes make some people ill.
      const on = rule.do !== 'flash' || calm || Math.floor((now - from) / 450) % 2 === 0
      return { color: rule.color || null, strength: on ? 1 : 0.3 }
    },
  }
}
export type Rules = ReturnType<typeof createRules>
