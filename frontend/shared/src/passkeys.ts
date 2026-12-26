/* The browser side of passkeys: JSON from the server to the shapes
 * navigator.credentials wants, and its answer back to JSON. */

type Json = Record<string, unknown>

function toBytes(text: unknown): ArrayBuffer {
  const base64 = String(text).replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0)).buffer
}

function toText(buffer: ArrayBuffer): string {
  let binary = ''
  new Uint8Array(buffer).forEach((byte) => (binary += String.fromCharCode(byte)))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const withId = (item: Json) => ({ ...item, id: toBytes(item.id) })

/**
 * True when this page can use passkeys: an https:// address with a name, or
 * localhost. Browsers refuse them on plain http and on IP addresses.
 */
export function passkeysUsable(): boolean {
  return (
    window.isSecureContext &&
    typeof window.PublicKeyCredential === 'function' &&
    !/^[\d.]+$|:/.test(window.location.hostname)
  )
}

function plainError(cause: unknown): Error {
  const name = (cause as { name?: string })?.name
  if (name === 'InvalidStateError') {
    return new Error('This device already has a passkey for this account.')
  }
  return new Error('No passkey was used. Try again, or sign in with your password.')
}

function toJson(credential: Credential | null, fields: string[]): Json {
  if (!credential) throw plainError(null)
  const { rawId, response } = credential as unknown as {
    rawId: ArrayBuffer
    response: Record<string, ArrayBuffer | null>
  }
  const answer = fields
    .map((key) => [key, response[key]] as const)
    .filter((entry): entry is readonly [string, ArrayBuffer] => Boolean(entry[1]))
    .map(([key, value]) => [key, toText(value)])
  return {
    id: credential.id,
    rawId: toText(rawId),
    type: credential.type,
    response: Object.fromEntries(answer),
  }
}

/** Use a passkey on this device. `options` is what the server sent. */
export async function askForPasskey(options: { publicKey: Json }): Promise<Json> {
  const { publicKey } = options
  const request = { ...publicKey, challenge: toBytes(publicKey.challenge) }
  const credential = await navigator.credentials
    .get({ publicKey: request as unknown as PublicKeyCredentialRequestOptions })
    .catch((cause: unknown) => Promise.reject(plainError(cause)))
  return toJson(credential, ['clientDataJSON', 'authenticatorData', 'signature', 'userHandle'])
}

/** Make a passkey on this device. */
export async function makePasskey(options: { publicKey: Json }): Promise<Json> {
  const { publicKey } = options
  const request = {
    ...publicKey,
    challenge: toBytes(publicKey.challenge),
    user: withId(publicKey.user as Json),
    excludeCredentials: ((publicKey.excludeCredentials as Json[] | undefined) ?? []).map(withId),
  }
  const credential = await navigator.credentials
    .create({ publicKey: request as unknown as PublicKeyCredentialCreationOptions })
    .catch((cause: unknown) => Promise.reject(plainError(cause)))
  return toJson(credential, ['clientDataJSON', 'attestationObject'])
}
