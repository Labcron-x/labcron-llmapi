import { Router } from 'express';
import { catalog } from '../data/proveedores-catalogo.js';
import { getDb } from '../db/index.js';
import { MODEL_PRICING } from '../db/model-pricing.js';
import {
  isDailyQuotaExhaustedError, isHedgeAbortError, isKeyAuthError, isModelNotFoundError,
  isRateLimitSignal, isTimeoutErrorText,
} from '../lib/error-classify.js';

export const modelConfigRouter = Router();

modelConfigRouter.get('/', (_req, res) => {
  res.json(catalog);
});

modelConfigRouter.get('/last-response', (_req, res) => {
  const lastResponse = getDb().prepare(`
    SELECT r.platform, COALESCE(NULLIF(r.served_model, ''), r.model_id) AS modelId,
           strftime('%Y-%m-%dT%H:%M:%fZ', r.created_at) AS createdAt,
           CASE WHEN r.platform = 'custom' THEN k.label END AS keyLabel
    FROM requests r
    LEFT JOIN api_keys k ON k.id = r.key_id
    WHERE r.status = 'success'
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT 1
  `).get();
  res.json({ lastResponse: lastResponse ?? null });
});

const modelPrices = new Map(MODEL_PRICING.flatMap(([platform, model, input, output]) =>
  input == null || output == null ? [] : [[`${platform}:${model}`, { input, output }] as const],
));

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

interface RequestSample {
  platform: string;
  modelId: string;
  keyId: number | null;
  status: 'success' | 'error';
  error: string | null;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number | null;
}

type FailureReason = 'quota' | 'overloaded' | 'timeout' | 'retired' | 'auth' | 'empty' | 'other';

function failureReason(message: string | null): FailureReason {
  if (!message) return 'other';
  const error = { message };
  const text = message.toLowerCase();
  if (isRateLimitSignal(error) || isDailyQuotaExhaustedError(error) || text.includes('resource has been exhausted')) return 'quota';
  if (isKeyAuthError(error)) return 'auth';
  if (isTimeoutErrorText(message) || isHedgeAbortError(error)) return 'timeout';
  if (isModelNotFoundError(error) || text.includes('is no longer available')) return 'retired';
  if (text.includes('empty completion')) return 'empty';
  if (/\b503\b|overloaded|currently experiencing high demand/.test(text)) return 'overloaded';
  return 'other';
}

interface PerformanceGroup {
  platform: string;
  modelId: string;
  keyId: number | null;
  price: { input: number; output: number } | null;
  successes: number;
  failures: number;
  failureReasons: Partial<Record<FailureReason, number>>;
  inputTokens: number;
  outputTokens: number;
  latencies: Map<number, number>;
}

modelConfigRouter.get('/performance', (req, res) => {
  const { from = '0000-01-01', to = '9999-12-31' } = req.query;
  if (!isDate(from) || !isDate(to) || from > to) {
    res.status(400).json({ error: 'Expected an inclusive UTC date range (YYYY-MM-DD) with from <= to' });
    return;
  }

  // Each dispatched failure already has its own requests row. Use the
  // successful hop's duration when available so retries don't slow its score.
  const samples = getDb().prepare(`
    SELECT r.platform, COALESCE(NULLIF(r.served_model, ''), r.model_id) AS modelId,
           r.key_id AS keyId, r.status, r.error, r.input_tokens AS inputTokens, r.output_tokens AS outputTokens,
           CASE WHEN r.status = 'success' THEN COALESCE((
             SELECT a.duration_ms FROM request_attempts a
             WHERE a.request_id = r.id AND a.outcome = 'ok'
               AND a.platform = r.platform AND a.model_id = r.model_id
             ORDER BY a.ordinal DESC LIMIT 1
           ), r.latency_ms) END AS latencyMs
    FROM requests r
    WHERE r.created_at >= ? AND r.created_at <= ? AND r.status IN ('success', 'error')
  `).all(`${from} 00:00:00`, `${to} 23:59:59.999`) as RequestSample[];

  const groups = new Map<string, PerformanceGroup>();
  for (const { platform, modelId, keyId, status, error, inputTokens, outputTokens, latencyMs } of samples) {
    const id = JSON.stringify([platform, modelId, keyId]);
    let group = groups.get(id);
    if (!group) {
      group = {
        platform, modelId, keyId, price: modelPrices.get(`${platform}:${modelId}`) ?? null,
        successes: 0, failures: 0, failureReasons: {}, inputTokens: 0, outputTokens: 0, latencies: new Map(),
      };
      groups.set(id, group);
    }
    group.successes += Number(status === 'success');
    if (status === 'error') {
      group.failures += 1;
      const reason = failureReason(error);
      group.failureReasons[reason] = (group.failureReasons[reason] ?? 0) + 1;
    }
    group.inputTokens += inputTokens;
    group.outputTokens += outputTokens;
    if (latencyMs != null && latencyMs >= 0) {
      group.latencies.set(latencyMs, (group.latencies.get(latencyMs) ?? 0) + 1);
    }
  }

  res.json([...groups.values()].map(group => ({ ...group, latencies: [...group.latencies] })));
});
