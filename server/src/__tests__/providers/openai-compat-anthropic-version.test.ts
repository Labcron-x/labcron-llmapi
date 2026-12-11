import dns from 'node:dns';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OpenAICompatProvider } from '../../providers/openai-compat.js';

describe('Anthropic version header on OpenAI-compatible catalogs', () => {
  const anthropicUrl = 'https://api.anthropic.com/v1';

  beforeEach(() => {
    vi.spyOn<{ lookup: (host: string, options: dns.LookupAllOptions) => Promise<dns.LookupAddress[]> }, 'lookup'>(
      dns.promises, 'lookup',
    ).mockResolvedValue([{ address: '203.0.113.10', family: 4 }]);
  });
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['Anthropic', anthropicUrl, undefined, '2023-06-01'],
    ['Anthropic with a configured version', anthropicUrl, { 'Anthropic-Version': '2023-01-01' }, '2023-01-01'],
    ['OpenAI', 'https://api.openai.com/v1', undefined, null],
    ['a look-alike host', 'https://api.anthropic.com.evil.test/v1', undefined, null],
  ] as const)('sends the expected catalog headers for %s', async (_name, baseUrl, extraHeaders, version) => {
    const fetchMock = vi.spyOn(global, 'fetch')
      .mockResolvedValue(new Response(null, { status: 401 })) // Reject the probe with a made-up key.
      .mockResolvedValueOnce(Response.json({ data: [] }))
      .mockResolvedValueOnce(Response.json({ data: [] }));
    const provider = new OpenAICompatProvider({ platform: 'custom', name: 'Custom', baseUrl, extraHeaders });

    expect((await provider.fetchModelCatalog('test-key')).ok).toBe(true);
    expect(await provider.validateKey('test-key')).toBe(true);

    for (const [url, init] of fetchMock.mock.calls.slice(0, 2)) {
      expect(url).toBe(`${baseUrl}/models`);
      expect(init?.method).toBe('GET');
      const headers = new Headers(init?.headers);
      expect(headers.get('authorization')).toBe('Bearer test-key');
      expect(headers.get('anthropic-version')).toBe(version);
    }
  });

  it('omits the default version from Anthropic chat after fetching the catalog', async () => {
    const fetchMock = vi.spyOn(global, 'fetch')
      .mockResolvedValueOnce(Response.json({ data: [] }))
      .mockResolvedValueOnce(Response.json({
        choices: [{ index: 0, message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' }],
      }));
    const provider = new OpenAICompatProvider({ platform: 'custom', name: 'Anthropic', baseUrl: anthropicUrl });

    await provider.fetchModelCatalog('test-key');
    await provider.chatCompletion('test-key', [{ role: 'user', content: 'hi' }], 'claude-test');

    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe(`${anthropicUrl}/chat/completions`);
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).has('anthropic-version')).toBe(false);
  });
});
