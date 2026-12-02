import { describe, expect, it } from 'vitest'
import { ordenarPorRendimiento, proveedoresSinKey, type AnaliticaPlataforma } from './labcron-setup-wizard'

const catalogo = [
  { platform: 'openrouter' },
  { platform: 'mistral' },
  { platform: 'nvidia' },
  { platform: 'cloudflare' },
  { platform: 'jamai' },
  { platform: 'together' },
]

describe('ordenarPorRendimiento', () => {
  it('mantiene el orden del catálogo si no hay analíticas ni keys', () => {
    const res = ordenarPorRendimiento(catalogo, [], undefined)
    expect(res.map(p => p.platform)).toEqual(['openrouter', 'mistral', 'nvidia', 'cloudflare', 'jamai', 'together'])
  })

  it('ordena por capas A (datos válidos) → B (verde) → C (falta/guardada) → D (roja o éxito < 50)', () => {
    const keys = [
      { platform: 'openrouter', status: 'invalid' }, // D: luz roja aunque tenga analítica buena
      { platform: 'mistral', status: 'healthy' }, // B: verde sin datos suficientes (requests < 3)
      { platform: 'nvidia', status: 'healthy' }, // D: éxito < 50%
      { platform: 'cloudflare', status: 'healthy' }, // A: datos válidos
      { platform: 'jamai', status: 'unknown', autoHealthCheck: false }, // C: guardada sin verificar
      // together: sin key -> C
    ]
    const analiticas: AnaliticaPlataforma[] = [
      { providerId: 'openrouter', requests: 20, successRate: 99, avgTokensPerSecond: 80, avgLatencyMs: 200 },
      { providerId: 'mistral', requests: 2, successRate: 100, avgTokensPerSecond: 90, avgLatencyMs: 100 },
      { providerId: 'nvidia', requests: 5, successRate: 40, avgTokensPerSecond: 50, avgLatencyMs: 300 },
      { providerId: 'cloudflare', requests: 10, successRate: 95, avgTokensPerSecond: 40, avgLatencyMs: 500 },
    ]
    const res = ordenarPorRendimiento(catalogo, keys, analiticas)
    expect(res.map(p => p.platform)).toEqual([
      'cloudflare', // Capa A
      'mistral',    // Capa B
      'jamai',      // Capa C (orden de catálogo)
      'together',   // Capa C (orden de catálogo)
      'openrouter', // Capa D (orden de catálogo)
      'nvidia',     // Capa D (orden de catálogo)
    ])
  })

  it('desempata en capa A por successRate desc, avgTokensPerSecond desc (null al final) y avgLatencyMs asc', () => {
    const lista = [
      { platform: 'a' },
      { platform: 'b' },
      { platform: 'c' },
      { platform: 'd' },
      { platform: 'e' },
    ]
    const keys = lista.map(p => ({ platform: p.platform, status: 'healthy' }))
    const analiticas: AnaliticaPlataforma[] = [
      { providerId: 'a', requests: 5, successRate: 90, avgTokensPerSecond: 30, avgLatencyMs: 100 },
      { providerId: 'b', requests: 5, successRate: 95, avgTokensPerSecond: null, avgLatencyMs: 100 },
      { providerId: 'c', requests: 5, successRate: 95, avgTokensPerSecond: 50, avgLatencyMs: 400 },
      { providerId: 'd', requests: 5, successRate: 95, avgTokensPerSecond: 50, avgLatencyMs: 200 },
      { providerId: 'e', requests: 5, successRate: 98, avgTokensPerSecond: 10, avgLatencyMs: 900 },
    ]
    const res = ordenarPorRendimiento(lista, keys, analiticas)
    expect(res.map(p => p.platform)).toEqual(['e', 'd', 'c', 'b', 'a'])
  })

  it('asocia analíticas custom:<baseUrl> y keys custom por label en proveedores pagados', () => {
    const pagados = [
      { platform: 'openai' },
      { platform: 'anthropic' },
      { platform: 'deepseek' },
    ]
    const keys = [
      { platform: 'custom', label: 'Claude', status: 'healthy' },
      { platform: 'custom', label: 'ChatGPT', status: 'invalid' },
    ]
    const analiticas: AnaliticaPlataforma[] = [
      { providerId: 'custom:https://api.anthropic.com/v1', requests: 8, successRate: 99, avgTokensPerSecond: 60, avgLatencyMs: 300 },
    ]
    const res = ordenarPorRendimiento(pagados, keys, analiticas)
    expect(res.map(p => p.platform)).toEqual(['anthropic', 'deepseek', 'openai'])
  })

  it('proveedoresSinKey reconoce endpoints custom de pago por su label', () => {
    const base = proveedoresSinKey([])
    const conDosCustom = proveedoresSinKey([
      { platform: 'custom', label: 'Claude' },
      { platform: 'custom', label: 'Kimi' },
    ])
    expect(conDosCustom).toBe(base - 2)
  })
})
