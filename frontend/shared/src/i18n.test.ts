import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

let i18n: typeof import('./i18n')

beforeEach(async () => {
  vi.resetModules()
  i18n = await import('./i18n')
})
afterEach(() => {
  delete window.__OD_I18N__
  document.documentElement.lang = ''
})

function speak(messages: Record<string, string>) {
  window.__OD_I18N__ = {
    locale: 'de-DE',
    messages: Object.fromEntries(
      Object.entries(messages).map(([text, words]) => [i18n.messageKey(text), words]),
    ),
  }
}

test('keys match the ones the server builds', () => {
  // Same values as tests/test_locale_languages.py.
  expect(i18n.messageKey('Save')).toBe('1zsap8x3yrr')
  expect(i18n.messageKey('Loading… 日本 🎮')).toBe('4qe17oy9os')
})

test('hands English back without a catalog, and for text it does not know', () => {
  expect(i18n.t('Save')).toBe('Save')
  speak({ Save: 'Speichern' })
  expect(i18n.t('Save')).toBe('Speichern')
  expect(i18n.t('Brand new text')).toBe('Brand new text')
})

test('places values where the translation wants them', () => {
  speak({ '{0} of {1}': 'von {1}: {0}' })
  expect(i18n.tf('{0} of {1}', [2, 9])).toBe('von 9: 2')
})

test('keeps elements and their attributes', () => {
  speak({ 'Open <0>{0}</0> now': 'Jetzt <0>{0}</0> öffnen' })
  const link = createElement('a', { href: '/x' })
  const html = renderToStaticMarkup(
    createElement('p', null, i18n.tx('Open <0>{0}</0> now', ['Doom'], [link])),
  )
  expect(html).toBe('<p>Jetzt <a href="/x">Doom</a> öffnen</p>')
})

test('dates follow a picked language, and the browser until then', () => {
  document.documentElement.lang = 'en'
  expect(i18n.pageLocale()).toBeUndefined()
  document.documentElement.lang = 'de-CH'
  expect(i18n.pageLocale()).toBe('de-CH')
})
