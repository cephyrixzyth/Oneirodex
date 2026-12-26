import { expect, test } from 'vitest'
import { weekSentence } from './PlayWeekLine'

const top_game = { uuid: 'a', name: 'Alpha', seconds: 7200 }

test.each([
  [
    { seconds: 0, games: 0, usual_seconds: null, top_game: null },
    'Nothing played in the last 7 days.',
  ],
  [
    { seconds: 0, games: 0, usual_seconds: 3600, top_game: null },
    'Nothing played in the last 7 days. Your usual week is 1 h.',
  ],
  [
    { seconds: 7200, games: 1, usual_seconds: null, top_game },
    'You played 2 h across 1 game in the last 7 days.',
  ],
  [
    { seconds: 9000, games: 2, usual_seconds: 3600, top_game },
    'You played 2 h 30 min across 2 games in the last 7 days, 1 h 30 min more than usual. Most of it went to Alpha (2 h).',
  ],
  [
    { seconds: 3000, games: 1, usual_seconds: 3600, top_game },
    'You played 50 min across 1 game in the last 7 days, about your usual.',
  ],
])('%#', (week, sentence) => {
  expect(weekSentence(week)).toBe(sentence)
})
