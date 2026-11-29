import { describe, expect, it } from 'vitest'
import { decryptKeyBundle, encryptKeyBundle, parseKeyBundle } from './key-bundle'

const plaintext = JSON.stringify({
  version: 1,
  source: 'freellmapi',
  keys: [
    { platform: 'groq', key: 'gsk-secret', label: 'Work' },
    { platform: 'custom', key: 'no-key', label: 'Relay', baseUrl: 'http://127.0.0.1:8080/v1' },
  ],
})

describe('key bundle', () => {
  it('round-trips the export JSON', async () => {
    const bundle = await encryptKeyBundle(plaintext, 'correct horse battery')
    expect(bundle.format).toBe('labcron-keys')
    expect(bundle.v).toBe(1)
    expect(bundle.iter).toBeGreaterThanOrEqual(600_000)
    expect(bundle.salt).not.toBe(bundle.iv)
    expect(parseKeyBundle(JSON.stringify(bundle))).toEqual(bundle)
    expect(await decryptKeyBundle(bundle, 'correct horse battery')).toBe(plaintext)
  })

  it('fails with the wrong password', async () => {
    const bundle = await encryptKeyBundle(plaintext, 'correct horse battery')
    await expect(decryptKeyBundle(bundle, 'wrong password')).rejects.toThrow()
  })

  it('fails when the file is altered', async () => {
    const bundle = await encryptKeyBundle(plaintext, 'correct horse battery')
    const bytes = Uint8Array.from(atob(bundle.data), char => char.charCodeAt(0))
    bytes[0] ^= 1
    const altered = { ...bundle, data: btoa(String.fromCharCode(...bytes)) }
    await expect(decryptKeyBundle(altered, 'correct horse battery')).rejects.toThrow()
    expect(parseKeyBundle(JSON.stringify({ ...bundle, format: 'other' }))).toBeNull()
  })
})
