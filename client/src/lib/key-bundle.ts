export const KEY_BUNDLE_FORMAT = 'labcron-keys'
export const KEY_BUNDLE_VERSION = 1
export const KEY_BUNDLE_KDF = 'PBKDF2-SHA256'
export const KEY_BUNDLE_ITERATIONS = 600_000
export const KEY_BUNDLE_MIN_PASSWORD_LENGTH = 8

export interface KeyBundle {
  format: typeof KEY_BUNDLE_FORMAT
  v: typeof KEY_BUNDLE_VERSION
  kdf: typeof KEY_BUNDLE_KDF
  iter: number
  salt: string
  iv: string
  data: string
}

export function isKeyBundleCryptoAvailable(): boolean {
  return typeof globalThis.crypto?.subtle?.encrypt === 'function'
    && typeof globalThis.crypto.subtle.decrypt === 'function'
}

function requireWebCrypto(): Crypto {
  if (!isKeyBundleCryptoAvailable()) throw new Error('WebCrypto is unavailable')
  return globalThis.crypto
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function deriveKey(webCrypto: Crypto, password: string, salt: Uint8Array<ArrayBuffer>, iterations: number, usage: 'encrypt' | 'decrypt') {
  const material = await webCrypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
  return webCrypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  )
}

export async function encryptKeyBundle(plaintext: string, password: string): Promise<KeyBundle> {
  const webCrypto = requireWebCrypto()
  const salt = webCrypto.getRandomValues(new Uint8Array(16))
  const iv = webCrypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(webCrypto, password, salt, KEY_BUNDLE_ITERATIONS, 'encrypt')
  const ciphertext = await webCrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plaintext))
  return {
    format: KEY_BUNDLE_FORMAT,
    v: KEY_BUNDLE_VERSION,
    kdf: KEY_BUNDLE_KDF,
    iter: KEY_BUNDLE_ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    data: toBase64(new Uint8Array(ciphertext)),
  }
}

export async function decryptKeyBundle(bundle: KeyBundle, password: string): Promise<string> {
  const webCrypto = requireWebCrypto()
  const key = await deriveKey(webCrypto, password, fromBase64(bundle.salt), bundle.iter, 'decrypt')
  const plaintext = await webCrypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(bundle.iv) },
    key,
    fromBase64(bundle.data),
  )
  return new TextDecoder().decode(plaintext)
}

export function parseKeyBundle(text: string): KeyBundle | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null) return null
  const bundle = parsed as Record<string, unknown>
  if (bundle.format !== KEY_BUNDLE_FORMAT || bundle.v !== KEY_BUNDLE_VERSION || bundle.kdf !== KEY_BUNDLE_KDF) return null
  if (typeof bundle.iter !== 'number' || !Number.isInteger(bundle.iter)
    || bundle.iter < KEY_BUNDLE_ITERATIONS || bundle.iter > 10_000_000) return null
  if (typeof bundle.salt !== 'string' || typeof bundle.iv !== 'string' || typeof bundle.data !== 'string') return null
  try {
    if (fromBase64(bundle.salt).length !== 16 || fromBase64(bundle.iv).length !== 12 || !bundle.data) return null
    fromBase64(bundle.data)
  } catch {
    return null
  }
  return bundle as unknown as KeyBundle
}
