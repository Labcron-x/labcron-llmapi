import { afterEach, describe, expect, it, vi } from 'vitest';
import { getProvider } from '../../providers/index.js';
import { AUTH_JSON_PROVIDER_MAP, detectPlatform } from '../../lib/key-parser.js';
import { BUILTIN_DISCOVERY_PLATFORMS } from '../../services/builtin-model-discovery.js';
import type { Platform } from '@freellmapi/shared/types.js';

// T33: Vercel AI Gateway ($5 free credit every 30 days) and MegaNova AI (free
// daily quota). Same guard as cn-providers.test.ts — a half-registered
// platform is unreachable — plus the key check: both answer /models to any
// key, so a made-up key must not come out valid.

const PLATFORMS: { platform: Platform; baseUrl: string; envPrefixes: string[]; jsonAliases: string[] }[] = [
  {
    platform: 'vercel',
    baseUrl: 'https://ai-gateway.vercel.sh/v1',
    envPrefixes: ['AI_GATEWAY_', 'VERCEL_AI_GATEWAY_'],
    jsonAliases: ['vercel'],
  },
  {
    platform: 'meganova',
    baseUrl: 'https://api.meganova.ai/v1',
    envPrefixes: ['MEGANOVA_'],
    jsonAliases: ['meganova'],
  },
];

const json = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json' },
});

afterEach(() => vi.restoreAllMocks());

describe('T33 free gateways: registration and key import', () => {
  it.each(PLATFORMS)('$platform is registered at its OpenAI-compatible base URL', ({ platform, baseUrl }) => {
    const provider = getProvider(platform) as unknown as { platform: string; baseUrl: string };
    expect(provider).toBeDefined();
    expect(provider.platform).toBe(platform);
    expect(provider.baseUrl).toBe(baseUrl);
  });

  it.each(PLATFORMS)('$platform resolves from its .env prefixes and auth.json aliases', ({ platform, envPrefixes, jsonAliases }) => {
    for (const prefix of envPrefixes) expect(detectPlatform(prefix)).toBe(platform);
    for (const alias of jsonAliases) expect(AUTH_JSON_PROVIDER_MAP[alias]).toBe(platform);
  });

  it.each(PLATFORMS)('$platform can fetch its models from the dashboard (built-in discovery)', ({ platform }) => {
    expect(BUILTIN_DISCOVERY_PLATFORMS).toContain(platform);
  });
});

describe('T33 free gateways: a made-up key is not valid', () => {
  it('Vercel checks the key on /v1/credits (401 on a bad key), not on the public /models', async () => {
    const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(json(401, {
      error: { message: 'Authentication failed. Create an API key and set in AI_GATEWAY_API_KEY environment variable' },
    }));
    expect(await getProvider('vercel')!.validateKey('vck_fake')).toMatchObject({ valid: false });
    expect(String(fetchSpy.mock.calls[0]![0])).toBe('https://ai-gateway.vercel.sh/v1/credits');
    expect(fetchSpy.mock.calls.some(([url]) => String(url).includes('/chat/completions'))).toBe(false);
  });

  it('Vercel accepts a key /v1/credits answers', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(json(200, { balance: '5.00', total_used: '0.00' }));
    expect(await getProvider('vercel')!.validateKey('vck_real')).toBe(true);
  });

  it('MegaNova: public /models, so a key every model refuses (403) is invalid', async () => {
    const catalog = { object: 'list', data: [
      { id: 'meganova-ai/manta-mini-1.0', tags: ['free'] },
      { id: 'zai-org/GLM-4.7-Flash', tags: ['free'] },
    ] };
    vi.spyOn(global, 'fetch').mockImplementation(async (url) => {
      if (String(url).endsWith('/models')) return json(200, catalog);
      return json(403, { error: { message: 'Invalid API key' } });
    });
    expect(await getProvider('meganova')!.validateKey('mn-fake')).toMatchObject({ valid: false });
  });
});
