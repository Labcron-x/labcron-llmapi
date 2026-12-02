import { describe, expect, it } from 'vitest'
import { contarProblemas } from './problemas'

describe('contarProblemas', () => {
  it('prioriza el estado de salud por id y usa el estado de la clave cuando falta', () => {
    const keys = [
      { id: 1, platform: 'groq', status: 'healthy' },
      { id: 2, platform: 'gemini', status: 'error' },
      { id: 3, platform: 'openrouter', status: 'error' },
    ]
    const healthKeys = [{ id: 2, status: 'healthy' }, { id: 1, status: 'error' }]

    expect(contarProblemas(keys, healthKeys)).toEqual({ proveedores: 2, claves: 2 })
    expect(contarProblemas(keys.slice(0, 1), healthKeys)).toEqual({ proveedores: 1, claves: 1 })
    expect(contarProblemas(keys.slice(1, 2), healthKeys)).toEqual({ proveedores: 0, claves: 0 })
  })

  it('excluye los estados healthy y unknown', () => {
    const keys = [
      { id: 1, platform: 'groq', status: 'healthy' },
      { id: 2, platform: 'gemini', status: 'unknown' },
    ]

    expect(contarProblemas(keys, undefined)).toEqual({ proveedores: 0, claves: 0 })
  })

  it('cuenta dos claves con problemas del mismo proveedor como un solo proveedor', () => {
    const keys = [
      { id: 1, platform: 'groq', status: 'error' },
      { id: 2, platform: 'groq', status: 'error' },
    ]

    expect(contarProblemas(keys, undefined)).toEqual({ proveedores: 1, claves: 2 })
  })

  it('separa los grupos custom por etiqueta recortada y reúne las claves sin etiqueta', () => {
    const keys = [
      { id: 1, platform: 'custom', status: 'error', groupLabel: ' Groq ' },
      { id: 2, platform: 'custom', status: 'error', groupLabel: 'Groq' },
      { id: 3, platform: 'custom', status: 'error', groupLabel: 'Otro' },
      { id: 4, platform: 'custom', status: 'error', groupLabel: ' ' },
      { id: 5, platform: 'custom', status: 'error', groupLabel: null },
      { id: 6, platform: 'custom', status: 'error' },
    ]

    expect(contarProblemas(keys, undefined)).toEqual({ proveedores: 3, claves: 6 })
  })
})
