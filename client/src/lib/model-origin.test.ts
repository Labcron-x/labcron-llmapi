import { describe, expect, it } from 'vitest'
import { origenModelo, type OrigenModelo } from './model-origin'

describe('origenModelo', () => {
  it.each<[string | null | undefined, string | null | undefined, OrigenModelo]>([
    ['http://127.0.0.1:3012/v1', 'Strata (local)', 'strata'],
    [null, 'Strata (local)', 'strata'],
    ['http://127.0.0.1:3011/v1', 'Labcron local (llama.cpp)', 'local'],
    ['http://localhost:3011/v1', undefined, 'local'],
    ['http://[::1]:3011/v1', undefined, 'local'],
    ['http://0.0.0.0:3011/v1', undefined, 'local'],
    ['https://api.openai.com/v1', 'OpenAI (API)', 'nube'],
    ['https://example.com/localhost', undefined, 'nube'],
    ['localhost:3011/v1', undefined, 'nube'],
    ['not a URL', undefined, 'nube'],
    [null, null, 'nube'],
    [undefined, undefined, 'nube'],
  ])('classifies endpoint %s with key label %s as %s', (endpointScope, keyLabel, origin) => {
    expect(origenModelo({ endpointScope, keyLabel })).toBe(origin)
  })
})
