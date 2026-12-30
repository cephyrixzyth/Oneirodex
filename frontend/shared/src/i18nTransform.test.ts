import { expect, test } from 'vitest'
import { transformSource } from '../i18n/transform.mjs'

function run(source: string, compared = new Set<string>()) {
  const messages: string[] = []
  const out = transformSource(source, 'member-app/src/x.tsx', {
    compared,
    onMessage: (text: string) => messages.push(text),
  })
  return { messages, code: (out?.code ?? '') as string }
}

test('wraps text, labels and messages', () => {
  const { messages } = run(`
    const a = <button aria-label="Close" className="od-btn od-btn--ghost">{busy ? 'Saving…' : 'Save'}</button>
    setError('Could not save.')
    const rows = [{ id: 'name', label: 'Name' }]
  `)
  expect(messages.sort()).toEqual(['Close', 'Could not save.', 'Name', 'Save', 'Saving…'])
})

test('a sentence with values and links stays one message', () => {
  const { messages } = run(
    `const a = <p>Open <a href="/x">{name}'s page</a> and read <code>{path}</code>.</p>`,
  )
  expect(messages).toEqual(["Open <0>{0}'s page</0> and read {1}."])
})

test('spells out plural endings', () => {
  expect(run(`const a = <p>{n} game{n === 1 ? '' : 's'}</p>`).messages).toEqual([
    '{0} game',
    '{0} games',
  ])
  expect(run('say(`${n} game${n === 1 ? "" : "s"} added`)').messages).toEqual([
    '{0} game added',
    '{0} games added',
  ])
})

test('leaves code and compared values alone', () => {
  const { code, messages } = run(
    `if (state === 'Not now') go('Not now', '/a b', 'od-x is-y'); el.querySelector('A b')`,
    new Set(['Not now']),
  )
  expect(messages).toEqual([])
  expect(code).toBe('')
})

test('dates use the page language', () => {
  expect(run('const a = d.toLocaleDateString()').code).toContain('toLocaleDateString(__odLocale())')
  expect(run('const a = d.toLocaleDateString("sv")').code).toBe('')
})
