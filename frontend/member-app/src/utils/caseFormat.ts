/** What sits in the tray when a game's case is opened. */
export type CaseFormat = 'cart' | 'floppy' | 'disc'

const CARTRIDGE = new Set(
  (
    'NES SNES N64 GB GBA GBC NDS N3DS VB SWITCH POKE_MINI GAME_WATCH ' +
    'SEGA_MD SEGA_MS SEGA_32X SEGA_GG SEGA_SG1000 SEGA_PICO ' +
    'ATARI_2600 ATARI_5200 ATARI_7800 LYNX JAGUAR PCE SUPERGRAFX NEOGEO NGP NGPC ' +
    'WS COLECO VECTREX INTV CHAF O2EM PSVITA MSX SUPERVISION GX4000 ASTROCADE ' +
    'ARCADIA CREATIVISION ADVISION STUDIO2'
  ).split(' '),
)

const FLOPPY = new Set(
  (
    'PCDOS AMIGA VICE_X64SC VICE_X128 VICE_XVIC VICE_XPLUS4 VICE_XPET ZX_SPECTRUM CPC ' +
    'ATARI_ST ATARI_8BIT APPLE_II X68000 PC_98 BBC_MICRO'
  ).split(' '),
)

/** Unknown systems get a disc, the commonest thing to find in a case. */
export function caseFormat(platform: string | null | undefined): CaseFormat {
  if (platform && CARTRIDGE.has(platform)) return 'cart'
  if (platform && FLOPPY.has(platform)) return 'floppy'
  return 'disc'
}
