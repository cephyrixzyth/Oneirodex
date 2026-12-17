import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { sceneAt } from './chapters'
import { OneiSceneView } from './OneiScene'

/**
 * The server's own error pages (a 404 or 500 reached by a direct load, before
 * any script runs) draw the same Onei slide as the app. They cannot run React,
 * so they embed this pre-rendered scene; the classes are colored by the theme
 * stylesheet the page links. Regenerate with ONEI_ERROR_SCENE_UPDATE=1.
 */
const target = resolve(__dirname, '../../../../oneirodex/utils/error_page_scene.svg')

it('the server error page scene matches the current Onei renderer', () => {
  const markup = renderToStaticMarkup(
    <OneiSceneView
      scene={sceneAt(3, 1)}
      light="night"
      weather="clear"
      className="od-error-slide__scene"
    />,
  )
  if (process.env.ONEI_ERROR_SCENE_UPDATE === '1' || !existsSync(target)) {
    writeFileSync(target, `${markup}\n`)
  }
  expect(readFileSync(target, 'utf8').trim()).toBe(markup)
})
