import type { ApiKey } from '../../../../shared/types'

type Price = number | number[]
type Rates = { input: Price; output: Price }
export type Cost = { min: number; max: number }
export type GroupBy = 'provider' | 'model' | 'key'
export type Weights = { success: number; speed: number; cost: number }

export const failureReasonCodes = ['quota', 'overloaded', 'timeout', 'retired', 'auth', 'empty', 'other'] as const
type FailureReasons = Partial<Record<(typeof failureReasonCodes)[number], number>>

export interface PerformanceSample {
  platform: string
  modelId: string
  keyId: number | null
  price: Rates | null
  successes: number
  failures: number
  failureReasons?: FailureReasons
  inputTokens: number
  outputTokens: number
  latencies: [ms: number, count: number][]
}

export interface PerformanceTemplate {
  name: string
  baseUrl: string
  builtinPlatform?: string
  models: (Rates & { id: string })[]
}

function costFor(sample: PerformanceSample, rates: Rates | null): Cost | null {
  const { inputTokens, outputTokens } = sample
  if (inputTokens === 0 && outputTokens === 0) return { min: 0, max: 0 }
  if (!rates) return null
  const input = [rates.input].flat()
  const output = [rates.output].flat()
  return {
    min: (Math.min(...input) * inputTokens + Math.min(...output) * outputTokens) / 1_000_000,
    max: (Math.max(...input) * inputTokens + Math.max(...output) * outputTokens) / 1_000_000,
  }
}

function endpointOf(url: string | null | undefined) {
  const endpoint = url?.trim().replace(/\/+$/, '')
  return endpoint && URL.canParse(endpoint) ? endpoint : null
}

function endpointLabel(endpoint: string) {
  const { host, pathname } = new URL(endpoint)
  return host + pathname.replace(/^\/$/, '')
}

interface Totals {
  id: string
  provider: string
  providerKnown: boolean
  model: string | null
  keyLabel: string | null
  successes: number
  failures: number
  failureReasons: FailureReasons
  inputTokens: number
  outputTokens: number
  cost: Cost | null
  latencies: Map<number, number>
}

export function summarizePerformance(
  samples: PerformanceSample[], keys: ApiKey[], templates: PerformanceTemplate[], groupBy: GroupBy,
) {
  const keysById = new Map(keys.map(key => [key.id, key]))
  const templatesByEndpoint = new Map(templates.map(template => [endpointOf(template.baseUrl), template]))
  const templatesByPlatform = new Map(templates.map(template => [template.builtinPlatform, template]))
  const groups = new Map<string, Totals>()

  for (const sample of samples) {
    const { platform, modelId, keyId } = sample
    const key = keyId == null ? undefined : keysById.get(keyId)
    const endpoint = platform === 'custom' ? endpointOf(key?.baseUrl) : null
    const template = platform === 'custom' ? templatesByEndpoint.get(endpoint ?? '') : templatesByPlatform.get(platform)
    const providerId = endpoint ?? (platform === 'custom' && keyId != null ? `custom:${keyId}` : platform)
    const model = groupBy === 'model' ? modelId : null
    const id = JSON.stringify([providerId, model, groupBy === 'key' ? keyId : null])
    let group = groups.get(id)
    if (!group) {
      const provider = template?.name ?? (endpoint
        ? key?.groupLabel || endpointLabel(endpoint)
        : platform)
      const keyLabel = key?.keyless || keyId == null ? null : [key?.label, key?.maskedKey || `#${keyId}`].filter(Boolean).join(' · ')
      group = {
        id, provider, providerKnown: platform !== 'custom' || endpoint != null, model,
        keyLabel: groupBy === 'key' || (!endpoint && platform === 'custom') ? keyLabel : null,
        successes: 0, failures: 0, failureReasons: {}, inputTokens: 0, outputTokens: 0, cost: { min: 0, max: 0 },
        latencies: new Map(),
      }
      groups.set(id, group)
    }

    group.successes += sample.successes
    group.failures += sample.failures
    for (const reason of failureReasonCodes) {
      const count = sample.failureReasons?.[reason]
      if (count) group.failureReasons[reason] = (group.failureReasons[reason] ?? 0) + count
    }
    group.inputTokens += sample.inputTokens
    group.outputTokens += sample.outputTokens
    const cost = costFor(sample, sample.price ?? template?.models.find(model => model.id === modelId) ?? null)
    group.cost = group.cost && cost ? { min: group.cost.min + cost.min, max: group.cost.max + cost.max } : null
    for (const [ms, count] of sample.latencies) {
      group.latencies.set(ms, (group.latencies.get(ms) ?? 0) + count)
    }
  }

  return [...groups.values()].map(({ latencies, ...group }) => {
    const buckets = [...latencies].sort(([a], [b]) => a - b)
    const count = buckets.reduce((sum, [, frequency]) => sum + frequency, 0)
    const requests = group.successes + group.failures
    return {
      ...group, requests,
      successRate: requests ? group.successes / requests : 0,
      p50: percentile(buckets, Math.ceil(0.50 * count)),
      p95: percentile(buckets, Math.ceil(0.95 * count)),
      costPerThousand: group.cost && group.successes > 0 ? {
        min: group.cost.min * 1000 / group.successes,
        max: group.cost.max * 1000 / group.successes,
      } : null,
    }
  })
}

function percentile(buckets: [number, number][], rank: number) {
  for (const [ms, frequency] of buckets) {
    rank -= frequency
    if (rank <= 0) return ms
  }
  return null
}

function lowerIsBetter(values: (number | null)[]) {
  let min = Infinity
  let max = -Infinity
  for (const value of values) {
    if (value == null) continue
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  return (value: number | null) => {
    if (value == null) return 0
    return min === max ? 1 : (max - value) / (max - min)
  }
}

export function rankPerformance(rows: ReturnType<typeof summarizePerformance>, weights: Weights) {
  const speedScore = lowerIsBetter(rows.map(row => row.p95))
  const costScore = lowerIsBetter(rows.map(row => row.costPerThousand?.max ?? null))
  const totalWeight = weights.success + weights.speed + weights.cost
  return rows.map(row => ({
    ...row,
    score: totalWeight === 0 ? null : 100 * (
      weights.success * row.successRate +
      weights.speed * speedScore(row.p95) +
      weights.cost * costScore(row.costPerThousand?.max ?? null)
    ) / totalWeight,
  })).sort((a, b) =>
    (b.score ?? 0) - (a.score ?? 0) || b.successes - a.successes || b.requests - a.requests || a.id.localeCompare(b.id),
  )
}
