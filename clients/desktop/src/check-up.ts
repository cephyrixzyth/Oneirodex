/**
 * Why a game will not start, in plain words, and files here no game uses.
 *
 * The native side (check_up.rs) looks and answers with short codes. This file
 * holds the words, so nothing a server sent ends up in a sentence as markup.
 */
import { invoke } from '@tauri-apps/api/core'

import { loadPortInstalls } from './ports.js'

export interface Finding {
  code: string
  detail?: string
}

const SYSTEMS: Record<string, string> = { windows: 'Windows', linux: 'Linux', mac: 'a Mac' }

/** Runtimes by the files they bring. A game names the file, never the runtime. */
const RUNTIMES: [RegExp, string][] = [
  [/^(vcruntime140|msvcp140|concrt140|vccorlib140|vcomp140|mfc140)/, 'Visual C++ 2015 to 2022'],
  [/^(msvc[rp]120|vcomp120|mfc120)/, 'Visual C++ 2013'],
  [/^(msvc[rp]110|vcomp110|mfc110)/, 'Visual C++ 2012'],
  [/^(msvc[rp]100|vcomp100|mfc100)/, 'Visual C++ 2010'],
  [/^(msvc[rp]7[01]|mfc7[01])/, 'Visual C++ 2003'],
  [
    /^(d3dx(9|10|11)_|d3dcompiler_4[0-3]|d3dcsx_4|xinput1_[123]\.|xinput9|xaudio2_[0-7]|x3daudio1|xapofx1|xactengine)/,
    'DirectX (June 2010)',
  ],
  [/^(openal32|wrap_oal)/, 'OpenAL'],
  [/^physx/, 'PhysX'],
  [/^xlive/, 'Games for Windows – LIVE'],
  [/^mscoree/, '.NET Framework'],
  [/^(mfplat|mf|mfreadwrite|wmvcore|wmasf)\.dll/, 'Media Feature Pack for Windows N'],
]

function runtimeOf(dll: string): string | null {
  return RUNTIMES.find(([pattern]) => pattern.test(dll))?.[1] ?? null
}

/** One sentence or two for each thing found, the most likely cause first. */
export function describeFindings(findings: Finding[], canInstallRuntimes = false): string[] {
  const lines: string[] = []
  const runtimes = new Set<string>()
  const files: string[] = []
  let space = false
  for (const { code, detail = '' } of findings) {
    const name = detail || 'the game’s program'
    if (code === 'folder_missing')
      lines.push(
        'The game’s folder is gone. It was moved or deleted outside this app. Uninstall the game here, then install it again.',
      )
    else if (code === 'folder_closed')
      lines.push('This app may not open the game’s folder. Check who may read it.')
    else if (code === 'folder_empty')
      lines.push('The game’s folder is empty. Uninstall the game here, then install it again.')
    else if (code === 'no_program')
      lines.push(
        'There is no program to start in this folder. It may be a disc image or an installer that has to be opened first. Look with Show in Explorer.',
      )
    else if (code === 'program_missing')
      lines.push(
        `${name} is gone. A virus scanner often removes game files. Look in its quarantine, or install the game again.`,
      )
    else if (code === 'program_empty')
      lines.push(
        `${name} is empty, so the install did not finish. Uninstall the game and install it again.`,
      )
    else if (code === 'program_closed')
      lines.push(
        `${name} could not be read. A virus scanner may be holding it, or the game is still running.`,
      )
    else if (code === 'dos_program')
      lines.push(
        `${name} is a DOS or very old Windows program. This computer cannot run it directly. Open it with DOSBox, or play it in the browser if the server offers that.`,
      )
    else if (code === 'other_system')
      lines.push(
        `This is the version for ${SYSTEMS[detail] ?? 'another system'}, and this computer is not one.`,
      )
    else if (code === 'other_processor')
      lines.push(`${name} is made for a different kind of processor than this computer has.`)
    else if (code === 'needs_proton')
      lines.push(
        'This is a Windows game, and neither umu nor Wine was found here. Install umu-launcher or Wine, then try again.',
      )
    else if (code === 'not_runnable')
      lines.push('The game’s program is not marked as one that may run. Install the game again.')
    else if (code === 'missing_dll') {
      const runtime = runtimeOf(detail)
      if (runtime) runtimes.add(runtime)
      else files.push(detail)
    } else if (code === 'low_space') space = true
  }
  if (runtimes.size)
    lines.push(
      `Missing on this computer: ${[...runtimes].join(', ')}. ${
        canInstallRuntimes
          ? 'The game brought installers for what it needs. Press Install runtimes.'
          : 'Install it from its maker’s own site, then try again.'
      }`,
    )
  if (files.length)
    lines.push(
      `The game asks for files that are not here: ${files.slice(0, 5).join(', ')}${
        files.length > 5 ? ` and ${files.length - 5} more` : ''
      }. Install the game again. If they stay missing, a virus scanner may have removed them.`,
    )
  if (space)
    lines.push('This drive has less than 1 GB left. Some games close at once when it is full.')
  return lines
}

/** Windows and Linux answer a failed start with a number. */
export function explainLaunchError(message: string): string | null {
  const code = /os error (\d+)/i.exec(message)?.[1]
  switch (code) {
    case '740':
      return 'This game asks for administrator rights. Open its folder with Show in Explorer and start it there once with “Run as administrator”.'
    case '193':
    case '216':
      return 'Windows says this program is not made for this computer.'
    case '225':
    case '226':
      return 'Windows Security stopped this game because it takes it for a virus. Look at its protection history before you allow it.'
    case '1260':
      return 'A rule on this computer does not allow this program.'
    case '14001':
      return 'Missing on this computer: Visual C++ 2005 or 2008. Install it from Microsoft’s own site, then try again.'
    default:
      return null
  }
}

export async function checkGame(
  gameUuid: string,
  install: { extractPath: string; exePath?: string | null },
): Promise<Finding[]> {
  return invoke<Finding[]>('check_install', {
    gameUuid,
    extractPath: install.extractPath,
    exePath: install.exePath ?? null,
  })
}

/** What to say after a start that failed: the cause when one is known. */
export async function explainFailedStart(
  gameUuid: string,
  install: { extractPath: string; exePath?: string | null } | undefined,
  message: string,
  canInstallRuntimes = false,
): Promise<string> {
  const known = explainLaunchError(message)
  if (known) return known
  if (!install) return message
  const lines = await checkGame(gameUuid, install)
    .then((found) => describeFindings(found, canInstallRuntimes))
    .catch(() => [])
  return lines[0] ?? message
}

// ------------------------------------------------------------- the clean-up

export interface Leftover {
  path: string
  kind: 'partial' | 'archive' | 'stage' | 'installer' | 'previous' | 'saves' | 'folder'
  name: string
  bytes: number
  days: number
}

export interface Cleared {
  removed: number
  bytes: number
  failed: string[]
}

interface LeftoverGroup {
  title: string
  hint: string
  /** Ticked when the list opens: only what cannot hold anything of the member's own. */
  ticked: boolean
}

export const LEFTOVER_GROUPS: Record<Leftover['kind'], LeftoverGroup> = {
  stage: {
    title: 'Installs that were cut off',
    hint: 'Half-unpacked files. The game’s download is still there.',
    ticked: true,
  },
  archive: {
    title: 'Downloads no game uses',
    hint: 'Left behind by games that are no longer here.',
    ticked: true,
  },
  partial: {
    title: 'Half-finished downloads',
    hint: 'Without them, these downloads start again from the beginning.',
    ticked: false,
  },
  installer: {
    title: 'Downloads of games that are installed',
    hint: 'The games keep working. To install one again it is downloaded again.',
    ticked: false,
  },
  previous: {
    title: 'The version before the last update',
    hint: 'Kept so that a file the update replaced can be found again.',
    ticked: false,
  },
  folder: {
    title: 'Game folders this app does not know',
    hint: 'They may hold saves. Look inside before you remove one.',
    ticked: false,
  },
  saves: {
    title: 'Saves of games you uninstalled',
    hint: 'They go back when you install the game again.',
    ticked: false,
  },
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  if (bytes < 1024 ** 3) return `${Math.round(bytes / 1024 ** 2)} MB`
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`
}

/** Native ports are not in the install records, so their folders are named here. */
function foldersInUse(): string[] {
  return Object.values(loadPortInstalls()).flatMap((port) =>
    [port.extractPath, port.archivePath].filter(Boolean),
  )
}

export async function listLeftovers(): Promise<Leftover[]> {
  return invoke<Leftover[]>('list_leftovers', { inUse: foldersInUse() })
}

export async function clearLeftovers(paths: string[]): Promise<Cleared> {
  return invoke<Cleared>('clear_leftovers', { inUse: foldersInUse(), paths })
}

/** The game a file belongs to: our files start with its id. */
export function leftoverName(
  item: Leftover,
  games: readonly { uuid?: unknown; name?: unknown }[],
): string {
  const game = games.find(
    ({ uuid }) =>
      typeof uuid === 'string' &&
      uuid !== '' &&
      (item.name === uuid || item.name.startsWith(`${uuid}-`)),
  )
  if (typeof game?.name === 'string' && game.name) return game.name
  // A whole id says nothing to a person; its start is enough to tell two apart.
  return /^[0-9a-f]{8}-[0-9a-f-]{27}/i.test(item.name)
    ? `Unknown game (${item.name.slice(0, 8)})`
    : item.name
}

export function describeCleared(done: Cleared): string {
  const said =
    done.removed === 0
      ? 'Nothing was removed.'
      : `Removed ${done.removed} ${done.removed === 1 ? 'item' : 'items'}, ${formatBytes(done.bytes)} free again.`
  return done.failed.length
    ? `${said} In use or locked: ${done.failed.join(', ')}. Close the game and try again.`
    : said
}
