import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  classifyEgress,
  detectEgressCountry,
  getEgressCountry,
  resetEgressVerdicts,
  resetEgressCountry,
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
    it('returns unavailable for 5xx errors', () => {
      expect(classifyEgress({ ok: false, httpStatus: 500, message: 'Internal server error' })).toBe('unavailable');
      expect(classifyEgress({ ok: false, httpStatus: 502, message: 'Bad gateway' })).toBe('unavailable');
      expect(classifyEgress({ ok: false, httpStatus: 503, message: 'Service unavailable' })).toBe('unavailable');
      expect(classifyEgress({ ok: false, httpStatus: 550, message: 'Custom error' })).toBe('unavailable');
    });
    it('returns unavailable for other 4xx errors', () => {
      expect(classifyEgress({ ok: false, httpStatus: 400, message: 'Bad request' })).toBe('unavailable');
      expect(classifyEgress({ ok: false, httpStatus: 401, message: 'Unauthorized' })).toBe('unavailable');
      expect(classifyEgress({ ok: false, httpStatus: 402, message: 'Payment required' })).toBe('unavailable');
      expect(classifyEgress({ ok: false, httpStatus: 405, message: 'Method not allowed' })).toBe('unavailable');
      expect(classifyEgress({ ok: false, httpStatus: 408, message: 'Request timeout' })).toBe('unavailable');
      expect(classifyEgress({ ok: false, httpStatus: 413, message: 'Payload too large' })).toBe('unavailable');
      expect(classifyEgress({ ok: false, httpStatus: 414, message: 'URI too long' })).toBe('unavailable');
      expect(classifyEgress({ ok: false, httpStatus: 415, message: 'Unsupported media type' })).toBe('unavailable');
      expect(classifyEgress({ ok: false, httpStatus: 501, message: 'Not implemented' })).toBe('unavailable');
      expect(classifyEgress({ ok: false, httpStatus: 504, message: 'Gateway timeout' })).toBe('unavailable');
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