// T31: after a 200 from /models, OpenAICompatProvider.validateKey asks /models
// again with a made-up key to learn whether the endpoint checks keys at all.
// Adapter tests whose fetch mock answers 200 to everything use this to refuse
// that probe (401), like a provider whose /models really checks the key.
export const KEY_PROBE_AUTH = 'Bearer labcron-invalid-key-check';

export function isKeyProbe(init?: RequestInit): boolean {
  return new Headers(init?.headers).get('authorization') === KEY_PROBE_AUTH;
}
