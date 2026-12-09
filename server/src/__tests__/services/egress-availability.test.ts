import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { initDb, getDb } from '../../db/index.js';
import {
  classifyEgress,
  detectEgressCountry,
  getEgressCountry,
  resetEgressVerdicts,
  resetEgressCountry,
  initEgressPersistence,
  recordEgressVerdict,
  listEgressVerdicts,
  EGRESS_VERDICT_TTL_MS,
} from '../../services/egress-availability.js';

describe('classifyEgress', () => {
  beforeEach(() => {
    resetEgressVerdicts();
    resetEgressCountry();
  });

  describe('available', () => {
    it('returns available when ok is true', () => {
      expect(classifyEgress({ ok: true, httpStatus: 200, message: 'OK' })).toBe('available');
    });
  });

  describe('throttled', () => {
    it('returns throttled for 429 status', () => {
      expect(classifyEgress({ ok: false, httpStatus: 429, message: 'Rate limited' })).toBe('throttled');
    });
    it('returns throttled for rate limit in message', () => {
      expect(classifyEgress({ ok: false, httpStatus: null, message: 'You have reached your rate limit' })).toBe('throttled');
    });
    it('returns throttled for quota in message', () => {
      expect(classifyEgress({ ok: false, httpStatus: null, message: 'Quota exceeded' })).toBe('throttled');
    });
    it('returns throttled for too many requests in message', () => {
      expect(classifyEgress({ ok: false, httpStatus: null, message: 'Too many requests' })).toBe('throttled');
    });
  });

  describe('region_blocked', () => {
    it('returns region_blocked for 403 with country message', () => {
      expect(classifyEgress({ ok: false, httpStatus: 403, message: 'Not available in your region' })).toBe('region_blocked');
    });
    it('returns region_blocked for 403 with region message', () => {
      expect(classifyEgress({ ok: false, httpStatus: 403, message: 'Access denied from your region' })).toBe('region_blocked');
    });
    it('returns region_blocked for 451 with location message', () => {
      expect(classifyEgress({ ok: false, httpStatus: 451, message: 'unsupported_country' })).toBe('region_blocked');
    });
  });

  describe('lane_locked', () => {
    it('returns lane_locked for 403 with FreeTierError', () => {
      expect(classifyEgress({ ok: false, httpStatus: 403, message: 'FreeTierError: client not allowed' })).toBe('lane_locked');
    });
    it('returns lane_locked for free tier message', () => {
      expect(classifyEgress({ ok: false, httpStatus: 403, message: 'Free tier can only be used by approved clients' })).toBe('lane_locked');
    });
    it('returns lane_locked for client not allowed message', () => {
      expect(classifyEgress({ ok: false, httpStatus: 403, message: 'Client not allowed access' })).toBe('lane_locked');
    });
  });

  describe('unavailable', () => {
    it('returns unavailable for 404', () => {
      expect(classifyEgress({ ok: false, httpStatus: 404, message: 'Not found' })).toBe('unavailable');
    });
    it('returns unavailable for model not found message', () => {
      expect(classifyEgress({ ok: false, httpStatus: null, message: 'Model not found' })).toBe('unavailable');
    });
    it('returns unavailable for does not exist message', () => {
      expect(classifyEgress({ ok: false, httpStatus: null, message: 'The model does not exist' })).toBe('unavailable');
    });
    it('returns unavailable for decommissioned message', () => {
      expect(classifyEgress({ ok: false, httpStatus: null, message: 'This model has been decommissioned' })).toBe('unavailable');
    });
    it('returns unavailable for deprecated message', () => {
      expect(classifyEgress({ ok: false, httpStatus: null, message: 'This model is deprecated' })).toBe('unavailable');
    });
    it('5xx baja en el ranking (throttled), no saca', () => {
      expect(classifyEgress({ ok: false, httpStatus: 500, message: 'Internal server error' })).toBe('throttled');
      expect(classifyEgress({ ok: false, httpStatus: 502, message: 'Bad gateway' })).toBe('throttled');
      expect(classifyEgress({ ok: false, httpStatus: 503, message: 'Service unavailable' })).toBe('throttled');
      expect(classifyEgress({ ok: false, httpStatus: 550, message: 'Custom error' })).toBe('throttled');
    });
    it('otros 4xx no dan veredicto', () => {
      expect(classifyEgress({ ok: false, httpStatus: 400, message: 'Bad request' })).toBeNull();
      expect(classifyEgress({ ok: false, httpStatus: 401, message: 'Unauthorized' })).toBeNull();
      expect(classifyEgress({ ok: false, httpStatus: 402, message: 'Payment required' })).toBeNull();
      expect(classifyEgress({ ok: false, httpStatus: 405, message: 'Method not allowed' })).toBeNull();
      expect(classifyEgress({ ok: false, httpStatus: 408, message: 'Request timeout' })).toBeNull();
      expect(classifyEgress({ ok: false, httpStatus: 413, message: 'Payload too large' })).toBeNull();
      expect(classifyEgress({ ok: false, httpStatus: 414, message: 'URI too long' })).toBeNull();
      expect(classifyEgress({ ok: false, httpStatus: 415, message: 'Unsupported media type' })).toBeNull();
      expect(classifyEgress({ ok: false, httpStatus: 501, message: 'Not implemented' })).toBe('throttled');
      expect(classifyEgress({ ok: false, httpStatus: 504, message: 'Gateway timeout' })).toBeNull();
    });
  });

  describe('transport errors', () => {
    it('returns null for fetch failed', () => {
      expect(classifyEgress({ ok: false, httpStatus: null, message: 'fetch failed' })).toBe(null);
    });
    it('returns null for network error', () => {
      expect(classifyEgress({ ok: false, httpStatus: null, message: 'network error' })).toBe(null);
    });
    it('returns null for ECONNREFUSED', () => {
      expect(classifyEgress({ ok: false, httpStatus: null, message: 'ECONNREFUSED' })).toBe(null);
    });
    it('returns null for ENOTFOUND', () => {
      expect(classifyEgress({ ok: false, httpStatus: null, message: 'ENOTFOUND' })).toBe(null);
    });
    it('returns null for ETIMEDOUT', () => {
      expect(classifyEgress({ ok: false, httpStatus: null, message: 'ETIMEDOUT' })).toBe(null);
    });
    it('returns null for EAI_AGAIN', () => {
      expect(classifyEgress({ ok: false, httpStatus: null, message: 'EAI_AGAIN' })).toBe(null);
    });
    it('returns null for certificate error', () => {
      expect(classifyEgress({ ok: false, httpStatus: null, message: 'certificate error' })).toBe(null);
    });
    it('returns null for TLS error', () => {
      expect(classifyEgress({ ok: false, httpStatus: null, message: 'TLS handshake failed' })).toBe(null);
    });
    it('returns null for timeout', () => {
      expect(classifyEgress({ ok: false, httpStatus: null, message: 'Request timeout' })).toBe(null);
    });
  });
});

describe('detectEgressCountry', () => {
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    resetEgressVerdicts();
    resetEgressCountry();
    mockFetch = vi.fn();
    global.fetch = mockFetch as any;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('extracts 2-letter country code from loc= line', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      text: async () => 'ip=1.2.3.4\nloc=ES\nhostname=example.com',
    });

    const result = await detectEgressCountry();
    expect(result).toBe('ES');
  });

  it('ignores IP address field', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      text: async () => 'ip=1.2.3.4\nloc=US\nhostname=example.com',
    });

    const result = await detectEgressCountry();
    expect(result).toBe('US');
  });

  it('returns null when loc field is missing', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      text: async () => 'ip=1.2.3.4\nhostname=example.com',
    });

    const result = await detectEgressCountry();
    expect(result).toBeNull();
  });

  it('returns null when response is not ok', async () => {
    mockFetch.mockResolvedValue({ ok: false });

    const result = await detectEgressCountry();
    expect(result).toBeNull();
  });

  it('returns null on fetch error', async () => {
    mockFetch.mockRejectedValue(new Error('network error'));

    const result = await detectEgressCountry();
    expect(result).toBeNull();
  });
});

describe('getEgressCountry', () => {
  beforeEach(() => {
    resetEgressCountry();
  });

  it('returns cached country and timestamp', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => 'ip=1.2.3.4\nloc=FR\nhostname=example.com',
    });
    vi.stubGlobal('fetch', mockFetch);

    await detectEgressCountry();
    const result = getEgressCountry();
    expect(result.country).toBe('FR');
    expect(result.checkedAtMs).not.toBeNull();

    vi.restoreAllMocks();
  });

  it('returns null when country not yet detected', () => {
    const result = getEgressCountry();
    expect(result.country).toBeNull();
    expect(result.checkedAtMs).toBeNull();
  });
});

describe('persistencia', () => {
  beforeEach(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    resetEgressVerdicts();
  });

  afterEach(() => {
    resetEgressVerdicts();
    getDb().close();
  });

  const countRows = () => (getDb().prepare('SELECT COUNT(*) AS c FROM egress_verdicts').get() as { c: number }).c;

  it('graba los veredictos (key y sin key) y actualiza la fila al repetir modelo/key', () => {
    const db = getDb();
    initEgressPersistence(db);
    recordEgressVerdict({ platform: 'gemini', modelId: 'm1', keyId: 3, verdict: 'available', httpStatus: 200, detail: 'ok', probedAtMs: Date.now() });
    recordEgressVerdict({ platform: 'gemini', modelId: 'm2', keyId: null, verdict: 'throttled', httpStatus: 429, detail: 'rate', probedAtMs: Date.now() });
    expect(countRows()).toBe(2);

    recordEgressVerdict({ platform: 'gemini', modelId: 'm1', keyId: 3, verdict: 'unavailable', httpStatus: 404, detail: 'gone', probedAtMs: Date.now() });
    expect(countRows()).toBe(2);
  });

  it('recarga los veredictos tras un reinicio (key 0 con keyId null)', () => {
    const db = getDb();
    initEgressPersistence(db);
    recordEgressVerdict({ platform: 'gemini', modelId: 'm1', keyId: 3, verdict: 'available', httpStatus: 200, detail: 'ok', probedAtMs: Date.now() });
    recordEgressVerdict({ platform: 'gemini', modelId: 'm2', keyId: null, verdict: 'throttled', httpStatus: 429, detail: 'rate', probedAtMs: Date.now() });

    resetEgressVerdicts();
    initEgressPersistence(db);

    const list = listEgressVerdicts();
    expect(list).toHaveLength(2);
    expect(list.find(e => e.modelId === 'm2')?.keyId).toBeNull();
  });

  it('borra al cargar las filas más viejas que el TTL', () => {
    const db = getDb();
    db.prepare(`
      INSERT INTO egress_verdicts (platform, model_id, key_id, verdict, http_status, detail, probed_at_ms)
      VALUES ('gemini', 'old', 0, 'available', 200, 'ok', ?)
    `).run(Date.now() - EGRESS_VERDICT_TTL_MS - 1000);

    initEgressPersistence(db);

    expect(countRows()).toBe(0);
    expect(listEgressVerdicts()).toHaveLength(0);
  });

  it('sin initEgressPersistence el veredicto sigue solo en memoria y no lanza', () => {
    expect(() => {
      recordEgressVerdict({ platform: 'gemini', modelId: 'm1', keyId: null, verdict: 'available', httpStatus: 200, detail: 'ok', probedAtMs: Date.now() });
    }).not.toThrow();
    expect(listEgressVerdicts()).toHaveLength(1);
    expect(countRows()).toBe(0);
  });
});