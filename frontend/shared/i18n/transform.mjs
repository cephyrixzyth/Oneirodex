// Finds the text people see in the app sources and wraps it for translation at
// build time, so the sources themselves stay plain English. `extract.mjs` uses
// the same code to list every message, which keeps the catalogs and the build
// in step.
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import process from 'node:process'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { parse } = require('@babel/parser')
const traverse = require('@babel/traverse').default
const generate = require('@babel/generator').default
const b = require('@babel/types')

export const frontendRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const APPS = ['member-app', 'admin-app', 'shared']
const SKIP =
  /(\.test\.|\.d\.ts$|\/test[A-Z][^/]*$|\/vendor\/|\/shared\/src\/i18n\.ts$|generatedIconPaths|\/engines\.ts$)/

// Attributes that never hold words.
const CODE_ATTRS =
  /^(className|class|id|key|to|href|src|srcSet|type|name|value|defaultValue|d|viewBox|style|role|htmlFor|rel|target|method|action|accept|autoComplete|inputMode|pattern|transform|fill|stroke|points|as|variant|tone|kind|icon|slug|size|lang|dir|property|sizes|media|panelClassName|\w*ClassName|\w*Class|\w*Id|\w*Key|\w*Url|\w*Href|data-.*|aria-(hidden|live|controls|labelledby|describedby|current|haspopup|expanded|pressed|selected|sort|orientation|atomic|relevant|autocomplete|activedescendant|owns|busy|checked|disabled|invalid|modal|multiline|readonly|required|valuenow|valuemin|valuemax))$/
// Attributes and fields that always hold words, even a single one.
const WORDS =
  /^(aria-label|aria-description|aria-roledescription|aria-valuetext|title|label|placeholder|alt|heading|lede|caption|eyebrow|hint|help|description|blurb|body|summary|subtitle|text|note|empty|detail|short|message|tooltip|legend|cta|prompt|\w+(Label|Message|Title|Text|Hint|Heading|Description|Caption|Placeholder|Note|Copy))$/
// Fields that hold ids, code or stored values.
const CODE_PROPS =
  /^(id|key|slug|code|value|type|kind|icon|name|className|url|href|path|to|method|mode|state|status|role|event|format|accept|Accept|font|color|fill|stroke|background|transition|transform|animation|filter|cssText|sql|query|selector|family|era|headers|credentials|cache|'?Content-Type'?|\w+(Id|Key|Url|Path|Class|ClassName|Type|Color))$/
const MESSAGE_CALLS =
  /^(set\w*(Error|Message|Status|Notice|Note|Feedback|Info|Warning|Hint|Text|Label|Announcement)|show\w*Toast|toast\w*|notify|say|announce|confirm|alert|confirmDialog|messageOf|errorFromResponse|\w*[pP]lural\w*|checkbox|field|text|input|useAdminDocumentTitle|sign|resultError|fail|choice)$/
const CODE_CALLS =
  /^(querySelector\w*|getElement\w*|closest|matches|matchMedia|getItem|setItem|removeItem|includes|startsWith|endsWith|indexOf|lastIndexOf|split|replace|replaceAll|match|matchAll|search|test|exec|RegExp|addEventListener|removeEventListener|dispatchEvent|CustomEvent|Event|get|has|set|delete|append|apiFetch|fetch|import|require|URL|createElement|createElementNS|setAttribute|getAttribute|hasAttribute|removeAttribute|toggleAttribute|getContext|animate|contains|toggle|localeCompare|log|warn|debug|info|setProperty|getPropertyValue|postMessage|open|getExtension|createLazyComponent|clsx|cx|classNames|t|held|Error_|useQuery|useResource|Set|Map|keys|font|fillStyle|URLSearchParams)$/
const INLINE = new Set([
  'b',
  'strong',
  'em',
  'i',
  'u',
  'mark',
  'small',
  'span',
  'a',
  'Link',
  'NavLink',
])
// Shown as they are, but part of the sentence around them.
const OPAQUE = new Set(['code', 'kbd', 'br', 'var', 'time'])
const TEXT_ONLY = new Set(['option', 'title', 'textarea'])

const words = (text) =>
  !/^(https?:\/\/|\/)\S*$|^\S+@\S+$/.test(text.trim()) &&
  /\p{L}{2}/u.test(text.replace(/\{\d+\}|<\/?\d+>/g, ' '))

/** Text that reads like a sentence or a label rather than like code. */
export function prose(text) {
  const bare = text.replace(/\{\d+\}/g, '0').trim()
  if (!words(text) || !/\s/.test(bare) || !/[a-z]{2}/.test(bare)) return false
  if (/sans-serif|monospace/.test(bare)) return false
  // A long sentence may name a key or a file on the way.
  if (bare.split(/\s+/).length > 9 && /^[A-Z0-9].*[.!?)…]$/.test(bare) && !/[{}<>=]/.test(bare))
    return true
  if (/[{}<>=\\;_]|--|:\/\/|^[./#@]|\w\(|\w\/\w+\/|\d(px|rem|em|fr|vh|vw|dvh|deg|ms)\b/.test(bare))
    return false
  if (/(^|\s)(od|is|btn|has|bp|theme)-\w/.test(bare)) return false
  return /^["'“‘(¿¡]?[A-Z0-9]/.test(bare)
}

function memberName(node) {
  if (!node) return ''
  if (b.isIdentifier(node)) return node.name
  if (b.isMemberExpression(node) || b.isOptionalMemberExpression(node))
    return b.isIdentifier(node.property) ? node.property.name : ''
  return ''
}

const keyName = (node) =>
  b.isIdentifier(node.key) ? node.key.name : b.isStringLiteral(node.key) ? node.key.value : ''

/** Language names stay in their own language. */
const inLanguageList = (path) =>
  Boolean(path.findParent((p) => p.isVariableDeclarator() && memberName(p.node.id) === 'LANGUAGES'))

/** `KIND_LABELS = { tool: 'Utilities' }`: a table of words by their stored value. */
const WORD_TABLE =
  /(LABELS?|_PLURAL|_SHORT|_NAMES|^NAMES|WORDS?|^PLAIN|^KIND|CONDITIONS|COMPLETENESS|PAPERS|^SETS|DAYS|DETAIL_PANELS|BADGES|SCORED|^statusLabel)$/
const NAME_TABLE = /^((CORE|CONNECTOR|STORE|SYSTEM)_|.*KEYWORDS$)/
const isWordTable = (node) =>
  WORD_TABLE.test(memberName(node)) && !NAME_TABLE.test(memberName(node))
const inWordTable = (path) => {
  const owner = path.findParent((p) => p.isVariableDeclarator() || p.isFunction())
  return Boolean(owner?.isVariableDeclarator() && isWordTable(owner.node.id))
}

/** `options={{ none: 'Nobody' }}` on a pick list. */
const inOptions = (path) => {
  const holder = path.parentPath.parentPath
  return holder.isJSXExpressionContainer() && holder.parent.name?.name === 'options'
}

/**
 * How sure the place around a literal makes us that it is shown to people:
 * 'label' or 'words' (always, 'label' even when code compares the text), 'maybe' (when it reads like prose) or 'no'.
 */
function placeOf(path) {
  let at = path
  for (;;) {
    const parent = at.parentPath
    if (!parent) return 'no'
    const node = parent.node
    if (parent.isJSXExpressionContainer()) {
      if (parent.parentPath.isJSXAttribute()) {
        at = parent
        continue
      }
      return 'words'
    }
    if (parent.isJSXAttribute()) {
      const name = b.isJSXNamespacedName(node.name) ? node.name.name.name : node.name.name
      if (CODE_ATTRS.test(name)) return 'no'
      return WORDS.test(name) ? 'label' : 'maybe'
    }
    if (parent.isConditionalExpression()) {
      if (at.key === 'test') return 'no'
      at = parent
      continue
    }
    if (parent.isLogicalExpression()) {
      if (at.key === 'left') return 'no'
      at = parent
      continue
    }
    if (
      parent.isParenthesizedExpression() ||
      parent.isTSAsExpression() ||
      parent.isTSNonNullExpression() ||
      parent.isTSSatisfiesExpression()
    ) {
      if (
        parent.isTSAsExpression() &&
        b.isTSTypeReference(node.typeAnnotation) &&
        memberName(node.typeAnnotation.typeName) === 'const'
      )
        return 'no'
      at = parent
      continue
    }
    if (parent.isObjectProperty()) {
      if (at.key === 'key') return 'no'
      const name = keyName(node)
      if (name === 'name' && inLanguageList(parent)) return 'no'
      if (WORDS.test(name) || inWordTable(parent) || inOptions(parent)) return 'label'
      return CODE_PROPS.test(name) ? (name === 'name' ? 'maybe' : 'no') : 'maybe'
    }
    if (
      parent.isCallExpression() ||
      parent.isOptionalCallExpression() ||
      parent.isNewExpression()
    ) {
      if (at.key === 'callee') return 'no'
      const callee = node.callee
      const name = memberName(callee)
      if (memberName(callee.object) === 'console') return 'no'
      if (MESSAGE_CALLS.test(name)) {
        // field('port', 'Port'): a lone lowercase word is the field's id.
        const text = b.isStringLiteral(path.node) ? path.node.value : ''
        return /^[a-z0-9_-]+$/.test(text) && !/plural/i.test(name) ? 'no' : 'words'
      }
      return CODE_CALLS.test(name) ? 'no' : 'maybe'
    }
    if (parent.isArrayExpression()) {
      // ['date_added', 'Newest']: a stored value beside the words for it.
      const [first] = node.elements
      if (
        at.key > 0 &&
        b.isStringLiteral(first) &&
        (/^[a-z0-9_:.-]*$/.test(first.value) || /^\P{Ll}+$/u.test(first.value)) &&
        node.elements.length <= 3 &&
        b.isStringLiteral(path.node) &&
        /^[A-Z][a-z]/.test(path.node.value)
      )
        return parent.findParent((p) => p.isJSXAttribute() && CODE_ATTRS.test(p.node.name.name))
          ? 'no'
          : 'label'
      return inWordTable(parent) ? 'label' : 'maybe'
    }
    if (parent.isVariableDeclarator()) {
      const name = memberName(node.id)
      if (/(class|cls|css|style|selector|url|path|key|query|font|transform)/i.test(name))
        return 'no'
      return /(Label|Message|Text|Title|Hint|label|message|text|title|hint)$/.test(name)
        ? 'words'
        : 'maybe'
    }
    if (parent.isAssignmentExpression()) {
      const name = memberName(node.left)
      if (
        /^(innerHTML|className|cssText|font|fillStyle|strokeStyle|transform|src|href|id|type|name)$/.test(
          name,
        )
      )
        return 'no'
      return /(textContent|innerText|title|label|message|placeholder|alt)$/i.test(name)
        ? 'words'
        : 'maybe'
    }
    if (parent.isAssignmentPattern()) {
      if (at.key === 'left') return 'no'
      const owner = parent.parentPath
      if (owner.isObjectProperty()) return WORDS.test(keyName(owner.node)) ? 'words' : 'no'
      return WORDS.test(memberName(node.left)) ? 'words' : 'maybe'
    }
    if (parent.isReturnStatement() || parent.isArrowFunctionExpression()) return 'maybe'
    return 'no'
  }
}

/** The same message with each short 's'-style choice written out in full. */
function spellOut(parts, build) {
  const find = (list) => {
    for (const part of list) {
      if (part.choice) return part
      const inner = part.element && find(part.parts)
      if (inner) return inner
    }
    return null
  }
  const target = find(parts)
  if (!target) return build(parts)
  const put = (list, text) =>
    list.map((part) => {
      if (part === target) return { text }
      return part.element ? { ...part, parts: put(part.parts, text) } : part
    })
  return b.conditionalExpression(
    target.choice,
    spellOut(put(parts, target.first), build),
    spellOut(put(parts, target.second), build),
  )
}

const literalText = (node) =>
  b.isStringLiteral(node)
    ? node.value
    : b.isNullLiteral(node)
      ? ''
      : b.isTemplateLiteral(node) && !node.expressions.length
        ? node.quasis[0].value.cooked
        : null

function partOf(node, choices) {
  if (b.isConditionalExpression(node) && choices.count < 2) {
    const first = literalText(node.consequent)
    const second = literalText(node.alternate)
    if (
      first !== null &&
      second !== null &&
      (words(first) || words(second) || /^(s|es)?$/.test(first + second))
    ) {
      choices.count += 1
      return { choice: node.test, first, second }
    }
  }
  const text = literalText(node)
  return text !== null ? { text } : { node }
}

const cleanJsx = (value) => {
  // React's own whitespace rule for text between tags.
  const lines = value.split(/\r\n|\n|\r/)
  let last = 0
  lines.forEach((line, i) => {
    if (/[^ \t]/.test(line)) last = i
  })
  let out = ''
  lines.forEach((line, i) => {
    let text = line.replace(/\t/g, ' ')
    if (i > 0) text = text.replace(/^ +/, '')
    if (i < lines.length - 1) text = text.replace(/ +$/, '')
    if (text) out += i < last ? `${text} ` : text
  })
  return out
}

const hasJsx = (node) => {
  let found = false
  b.traverseFast(node, (child) => {
    if (b.isJSXElement(child) || b.isJSXFragment(child)) found = true
  })
  return found
}

/**
 * Wrap one file. `compared` holds literals the code compares against, which
 * must keep their value unless they are certainly on screen.
 */
export function transformSource(source, filename, { compared, onMessage } = {}) {
  const ast = parse(source, { sourceType: 'module', plugins: ['typescript', 'jsx'] })
  const used = new Set()
  const names = { t: '__odT', tf: '__odF', tx: '__odX', pageLocale: '__odLocale' }
  const fn = (name) => {
    used.add(name)
    return b.identifier(names[name])
  }
  const report = (text, info = {}) => onMessage?.(text, { filename, ...info })
  const done = new WeakSet()
  const mark = (node) => {
    b.traverseFast(node, (child) => {
      if (b.isStringLiteral(child) || b.isTemplateLiteral(child)) done.add(child)
    })
    return node
  }

  const textMessage = (text, info) => {
    const [, before, body, after] = text.match(/^(\s*)([\s\S]*?)(\s*)$/)
    if (!words(body)) return b.stringLiteral(text)
    report(body, info)
    let out = b.callExpression(fn('t'), [b.stringLiteral(body)])
    if (before) out = b.binaryExpression('+', b.stringLiteral(before), out)
    if (after) out = b.binaryExpression('+', out, b.stringLiteral(after))
    return mark(out)
  }

  /** A run of text, values and inline elements as one message. */
  const runMessage = (parts, asText) =>
    spellOut(parts, (flat) => {
      const values = []
      const elements = []
      const write = (list) =>
        list
          .map((part) => {
            if (part.text !== undefined) return part.text
            if (part.element) {
              const at = elements.push(part.element) - 1
              return `<${at}>${write(part.parts)}</${at}>`
            }
            return `{${values.push(part.node) - 1}}`
          })
          .join('')
      const text = write(flat)
      if (!values.length && !elements.length) return textMessage(text)
      const [, before, body, after] = text.match(/^(\s*)([\s\S]*?)(\s*)$/)
      report(body, { rich: true })
      if (asText) {
        let out = b.callExpression(fn('tf'), [
          mark(b.stringLiteral(body)),
          b.arrayExpression(values),
        ])
        if (before) out = b.binaryExpression('+', mark(b.stringLiteral(before)), out)
        if (after) out = b.binaryExpression('+', out, mark(b.stringLiteral(after)))
        return out
      }
      const args = [mark(b.stringLiteral(body)), b.arrayExpression(values)]
      if (elements.length) args.push(b.arrayExpression(elements))
      const call = b.callExpression(fn('tx'), args)
      if (!before && !after) return call
      const kids = [b.jsxExpressionContainer(call)]
      if (before) kids.unshift(b.jsxExpressionContainer(mark(b.stringLiteral(before))))
      if (after) kids.push(b.jsxExpressionContainer(mark(b.stringLiteral(after))))
      return b.jsxFragment(b.jsxOpeningFragment(), b.jsxClosingFragment(), kids)
    })

  const childParts = (children, choices) =>
    children
      .map((child) => {
        if (b.isJSXText(child)) return { text: cleanJsx(child.value) }
        if (b.isJSXExpressionContainer(child)) {
          if (b.isJSXEmptyExpression(child.expression)) return { text: '' }
          if (hasJsx(child.expression)) return { wall: child }
          return partOf(child.expression, choices)
        }
        if (b.isJSXElement(child) && b.isJSXIdentifier(child.openingElement.name)) {
          if (OPAQUE.has(child.openingElement.name.name)) return { node: child }
          if (!INLINE.has(child.openingElement.name.name)) return { wall: child }
          const parts = childParts(child.children, choices)
          if (parts.some((part) => part.wall)) return { wall: child }
          const hasText = parts.some(
            (part) => part.element || part.choice || words(part.text || ''),
          )
          if (!hasText) return { node: child }
          const opening = b.jsxOpeningElement(
            child.openingElement.name,
            child.openingElement.attributes,
            true,
          )
          return { element: b.jsxElement(opening, null, [], true), parts, original: child }
        }
        return { wall: child }
      })
      .filter((part) => part.text !== '')

  const jsxChildren = (path) => {
    const children = path.node.children
    if (!children?.length) return
    const tag = path.isJSXElement()
      ? memberName(path.node.openingElement.name) || path.node.openingElement.name.name
      : ''
    if (tag === 'code' || tag === 'pre' || tag === 'style' || tag === 'script') return
    const out = []
    let run = []
    const flush = () => {
      const direct = run.some(({ part }) => part.text !== undefined && words(part.text))
      if (!direct) {
        out.push(...run.map(({ child }) => child))
        run = []
        return
      }
      // Too many choices in one sentence: leave the later ones as values.
      const message = runMessage(
        run.map(({ part }) => part),
        TEXT_ONLY.has(tag),
      )
      out.push(b.isJSXFragment(message) ? message : b.jsxExpressionContainer(message))
      run = []
    }
    let choices = { count: 0 }
    for (const child of children) {
      const [part] = childParts([child], choices)
      if (!part) continue
      if (part.wall) {
        flush()
        choices = { count: 0 }
        out.push(child)
      } else run.push({ part, child })
    }
    flush()
    path.node.children = out
  }

  // The library page looks its wording up while it runs: list it, leave it be.
  // The admin menu finds its pages by label: list the labels, they are translated where drawn.
  const drawnLater = /admin-app\/src\/components\/navConfig\.ts$/.test(
    filename.split(sep).join('/'),
  )
  const wordingTable = /member-app\/src\/i18n\.ts$/.test(filename.split(sep).join('/'))

  traverse(ast, {
    'JSXElement|JSXFragment': { enter: jsxChildren },
    'StringLiteral|TemplateLiteral': {
      enter(path) {
        const { node } = path
        if (done.has(node)) return
        if (path.parentPath.isTaggedTemplateExpression() || path.parentPath.isTSLiteralType())
          return
        if (path.isStringLiteral() || !node.expressions.length) {
          const text = path.isStringLiteral() ? node.value : node.quasis[0].value.cooked
          if (!words(text)) return
          if (wordingTable) {
            if (path.parentPath.isObjectProperty() && path.key === 'value') report(text)
            return
          }
          if (
            path.key === 0 &&
            path.listKey === 'arguments' &&
            memberName(path.parent.callee) === 't'
          )
            report(text)
          const place = placeOf(path)
          if (place === 'no') return
          if (
            place !== 'maybe'
              ? /^[a-z0-9]+([_./:-][a-z0-9]+)+$/i.test(text) &&
                !/^[A-Z][a-z]+([-/][A-Za-z]+)+$/.test(text)
              : !prose(text)
          )
            return
          if (
            place !== 'label' &&
            compared?.has(text) &&
            !path.findParent((p) => p.isJSXExpressionContainer() || p.isJSXAttribute())
          )
            return
          if (place !== 'maybe' && /^[a-z]+([A-Z][a-z]+)+$/.test(text)) return
          if (drawnLater) {
            report(text)
            return
          }
          const message = textMessage(text)
          done.add(node)
          path.replaceWith(
            path.parentPath.isJSXAttribute() ? b.jsxExpressionContainer(message) : message,
          )
          path.skip()
          return
        }
        const place = placeOf(path)
        if (place === 'no') return
        const choices = { count: 0 }
        const parts = []
        node.quasis.forEach((quasi, i) => {
          if (quasi.value.cooked) parts.push({ text: quasi.value.cooked })
          if (i < node.expressions.length) parts.push(partOf(node.expressions[i], choices))
        })
        const shape = parts
          .map((part) => part.text ?? (part.choice ? part.first || part.second : '{0}'))
          .join('')
        if (place !== 'maybe' ? !words(shape) || /^\S*$/.test(shape) : !prose(shape)) return
        if (!parts.some((part) => (part.text && words(part.text)) || part.choice)) return
        path.replaceWith(runMessage(parts, true))
      },
    },
    CallExpression(path) {
      // Dates and numbers follow the picked language too.
      const name = memberName(path.node.callee)
      const first = path.node.arguments[0]
      const open =
        !first ||
        (b.isIdentifier(first) && first.name === 'undefined') ||
        (b.isArrayExpression(first) && !first.elements.length)
      if (!open) return
      const intl =
        b.isMemberExpression(path.node.callee) && memberName(path.node.callee.object) === 'Intl'
      if (/^toLocale(Date|Time)?String$/.test(name) || (intl && first))
        path.node.arguments[0] = b.callExpression(fn('pageLocale'), [])
    },
    NewExpression(path) {
      const { callee, arguments: args } = path.node
      if (!b.isMemberExpression(callee) || memberName(callee.object) !== 'Intl') return
      if (!args[0] || (b.isIdentifier(args[0]) && args[0].name === 'undefined'))
        args[0] = b.callExpression(fn('pageLocale'), [])
    },
  })
  if (!used.size) return null
  ast.program.body.unshift(
    b.importDeclaration(
      [...used].map((name) => b.importSpecifier(b.identifier(names[name]), b.identifier(name))),
      b.stringLiteral('@oneirodex/ui/i18n.ts'),
    ),
  )
  return generate(
    ast,
    { sourceMaps: true, sourceFileName: filename, jsescOption: { minimal: true } },
    source,
  )
}

/** Every literal the sources compare something with. */
function comparedIn(source, into) {
  const ast = parse(source, { sourceType: 'module', plugins: ['typescript', 'jsx'] })
  const add = (node) => {
    if (b.isStringLiteral(node)) into.add(node.value)
  }
  traverse(ast, {
    BinaryExpression({ node }) {
      if (/^[!=]==?$/.test(node.operator)) {
        add(node.left)
        add(node.right)
      }
    },
    SwitchCase({ node }) {
      add(node.test)
    },
    TSLiteralType({ node }) {
      add(node.literal)
    },
    CallExpression({ node }) {
      if (/^(includes|startsWith|endsWith|indexOf|has)$/.test(memberName(node.callee))) {
        node.arguments.forEach(add)
        if (b.isArrayExpression(node.callee.object)) node.callee.object.elements.forEach(add)
      }
    },
  })
}

export function sourceFiles() {
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name)
      return entry.isDirectory() ? walk(path) : [path]
    })
  return APPS.flatMap((app) => walk(join(frontendRoot, app, 'src')))
    .filter(isSource)
    .sort()
}

export function isSource(path) {
  const id = path.split(sep).join('/')
  return /\.tsx?$/.test(id) && !SKIP.test(id)
}

export function comparedLiterals() {
  const found = new Set()
  for (const file of sourceFiles()) comparedIn(readFileSync(file, 'utf8'), found)
  return found
}

/** Vite plugin: translate at build and in the dev server, never under vitest. */
export function translateText() {
  let compared
  return {
    name: 'oneirodex-translate-text',
    enforce: 'pre',
    apply: () => !process.env.VITEST,
    transform(code, id) {
      const [file] = id.split('?')
      if (!isSource(file) || id.includes('?raw')) return null
      const inside = relative(frontendRoot, file).split(sep).join('/')
      if (!APPS.some((app) => inside.startsWith(`${app}/src/`))) return null
      compared ??= comparedLiterals()
      const out = transformSource(code, inside, { compared })
      return out && { code: out.code, map: out.map }
    },
  }
}
