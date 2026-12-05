import { expect, it } from 'vitest'
import type { ApiKey } from '../../../../shared/types'
import { rankPerformance, summarizePerformance, type PerformanceSample } from './performance-ranking'

const sample: PerformanceSample = {
  platform: 'custom', modelId: 't13-model', keyId: 1, price: null,
  successes: 9, failures: 1, inputTokens: 1_000_000, outputTokens: 500_000,
  latencies: [[200, 8], [500, 1]],
}

it('merges keys only within the same provider, preserves percentiles, and prices recorded usage', () => {
  const first = { id: 1, baseUrl: 'https://a.example/v1/', label: 'first' } as ApiKey
  const second = { ...first, id: 2, baseUrl: 'https://a.example/v1' }
  const other = { ...first, id: 3, baseUrl: 'https://b.example/v1' }
  const keys = [first, second, other]
  const templates = [{
    name: 'A', baseUrl: second.baseUrl, models: [{ id: sample.modelId, input: [1, 2], output: 4 }],
  }]
  const samples = [sample, { ...sample, keyId: 2, latencies: [[100, 9]] as PerformanceSample['latencies'] },
    { ...sample, keyId: 3 }]
  const rows = summarizePerformance(samples, keys, templates, 'provider')

  expect(rows).toHaveLength(2)
  expect(rows.find(row => row.provider === 'A')).toMatchObject({
    requests: 20, successRate: 0.9, p50: 100, p95: 500, inputTokens: 2_000_000, outputTokens: 1_000_000,
    cost: { min: 6, max: 8 }, costPerThousand: { min: 6_000 / 18, max: 8_000 / 18 },
  })
  expect(rows.find(row => row.provider === 'b.example/v1')).toMatchObject({ cost: null, costPerThousand: null })
  expect(summarizePerformance(samples, keys, templates, 'key')).toHaveLength(3)
  expect(summarizePerformance([sample, { ...sample, modelId: 'another' }], keys, templates, 'model')).toHaveLength(2)
})

it('sums failure reasons by provider, model and key', () => {
  const first = { ...sample, platform: 'google', failures: 2, failureReasons: { quota: 2 } }
  const samples = [
    first,
    { ...first, keyId: 2, failures: 4, failureReasons: { quota: 3, timeout: 1 } },
    { ...first, modelId: 'another', failures: 2, failureReasons: { quota: 1, empty: 1 } },
  ]

  expect(summarizePerformance(samples, [], [], 'provider')[0].failureReasons).toEqual({ quota: 6, timeout: 1, empty: 1 })
  const models = summarizePerformance(samples, [], [], 'model')
  expect(models.find(row => row.model === sample.modelId)?.failureReasons).toEqual({ quota: 5, timeout: 1 })
  expect(models.find(row => row.model === 'another')?.failureReasons).toEqual({ quota: 1, empty: 1 })
  const keys = summarizePerformance(samples, [], [], 'key')
  expect(keys.find(row => row.keyLabel === '#1')?.failureReasons).toEqual({ quota: 3, empty: 1 })
  expect(keys.find(row => row.keyLabel === '#2')?.failureReasons).toEqual({ quota: 3, timeout: 1 })
})

it('reorders the same history when reliability, speed or cost takes priority', () => {
  const rows = summarizePerformance([
    { ...sample, platform: 'groq', successes: 9, failures: 1, latencies: [[500, 9]], price: { input: 2, output: 2 } },
    { ...sample, platform: 'cerebras', successes: 8, failures: 2, latencies: [[100, 8]], price: { input: 3, output: 3 } },
    { ...sample, platform: 'google', successes: 7, failures: 3, latencies: [[300, 7]], price: { input: 0.2, output: 0.2 } },
  ], [], [], 'provider')

  expect(rankPerformance(rows, { success: 1, speed: 0, cost: 0 })[0].provider).toBe('groq')
  expect(rankPerformance(rows, { success: 0, speed: 1, cost: 0 })[0].provider).toBe('cerebras')
  expect(rankPerformance(rows, { success: 0, speed: 0, cost: 1 })[0].provider).toBe('google')
  expect(rankPerformance(rows, { success: 0, speed: 0, cost: 0 }).every(row => row.score == null)).toBe(true)
})
