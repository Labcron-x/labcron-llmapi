export type OrigenModelo = 'nube' | 'local' | 'strata'

export function origenModelo(e: { endpointScope?: string | null; keyLabel?: string | null }): OrigenModelo {
  if (e.keyLabel === 'Strata (local)') return 'strata'
  if (!e.endpointScope) return 'nube'

  try {
    // URL.hostname retains the brackets of an IPv6 address.
    const host = new URL(e.endpointScope).hostname
    return ['127.0.0.1', 'localhost', '[::1]', '0.0.0.0'].includes(host) ? 'local' : 'nube'
  } catch {
    return 'nube'
  }
}
