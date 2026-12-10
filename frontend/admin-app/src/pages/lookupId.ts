/**
 * Fix search saves a name for scans to search by. An operator who already
 * knows the game's IGDB, Steam or GOG entry often types that ID or store link
 * instead, which scans would then search for as a title and never find. This
 * recognizes those inputs so Fix search can send them to Manual identify,
 * where IDs are looked up. A bare number is never treated as an ID here,
 * because "1942" or "2064" is a real title.
 */
export type LookupId =
  { kind: 'igdb'; id: number; label: string } | { kind: 'store'; term: string; label: string }

const IGDB_RE = /^\s*igdb\s*[:#]\s*(\d{1,9})\s*$/i
const STEAM_RE =
  /^\s*(?:steam\s*[:#]\s*(\d{1,10})|(?:https?:\/\/)?store\.steampowered\.com\/app\/(\d{1,10})(?:[/?#].*)?)\s*$/i
const GOG_ID_RE = /^\s*gog\s*[:#]\s*(\d{5,12})\s*$/i
const GOG_URL_RE = /^\s*(?:https?:\/\/)?(?:www\.)?gog\.com\/(?:[a-z]{2}\/)?game\/[a-z0-9_-]+/i

export function parseLookupId(input: string | null | undefined): LookupId | null {
  const value = String(input || '')
  const igdb = IGDB_RE.exec(value)
  if (igdb) {
    const id = Number(igdb[1])
    return id > 0 ? { kind: 'igdb', id, label: `IGDB ID ${id}` } : null
  }
  const steam = STEAM_RE.exec(value)
  if (steam) {
    const id = Number(steam[1] || steam[2])
    return id > 0 ? { kind: 'store', term: `steam:${id}`, label: `Steam app ${id}` } : null
  }
  const gog = GOG_ID_RE.exec(value)
  if (gog) return { kind: 'store', term: `gog:${gog[1]}`, label: `GOG product ${gog[1]}` }
  if (GOG_URL_RE.test(value)) return { kind: 'store', term: value.trim(), label: 'GOG store link' }
  return null
}
