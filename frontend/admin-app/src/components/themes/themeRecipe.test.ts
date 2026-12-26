import { describe, expect, test } from 'vitest'
import { readingProblems, recipeFromText, recipeToText, STARTERS } from './themeRecipe'

describe('theme recipes', () => {
  test('a theme survives the trip through text', () => {
    const theme = { ...STARTERS[0], name: 'Café & Cards' }
    expect(recipeFromText(`  ${recipeToText(theme)}\n`)).toEqual(theme)
  })

  test('text that is not a whole theme is refused', () => {
    expect(recipeFromText('hello')).toBeNull()
    expect(recipeFromText('oneirodex-theme?name=A&base=default&text=fff')).toBeNull()
    expect(
      recipeFromText(recipeToText(STARTERS[0]).replace(/accent=\w+/, 'accent=url(x)')),
    ).toBeNull()
  })

  test('hard-to-read colours are named, and the offered colour fixes them', () => {
    const theme = { ...STARTERS[0], muted: '#2c3a22' }
    const [problem, ...others] = readingProblems(theme)
    expect(others).toEqual([])
    expect(problem).toMatchObject({ key: 'muted', what: 'Quiet text' })
    expect(readingProblems({ ...theme, muted: problem.fix! })).toEqual([])
  })

  test.each(STARTERS)('$name reads well', (theme) => {
    expect(readingProblems(theme)).toEqual([])
  })
})
