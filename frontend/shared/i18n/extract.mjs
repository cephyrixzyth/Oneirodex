// Prints every message of the web apps with the sources that show it, as JSON.
// `scripts/i18n.py` turns this into `oneirodex/locales/source.json`.
import { readFileSync } from 'node:fs'
import { relative, sep } from 'node:path'
import process from 'node:process'
import { comparedLiterals, frontendRoot, sourceFiles, transformSource } from './transform.mjs'

const compared = comparedLiterals()
const found = {}
for (const file of sourceFiles()) {
  const name = relative(frontendRoot, file).split(sep).join('/')
  transformSource(readFileSync(file, 'utf8'), name, {
    compared,
    onMessage(text) {
      const files = (found[text] ??= [])
      if (!files.includes(name)) files.push(name)
    },
  })
}
process.stdout.write(JSON.stringify(found))
