// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { ModelStatus } from './model-status'

it('refreshes the active profile, both orchestrators and the last response every ten seconds', async () => {
  const createdAt = '2026-10-04T00:00:00.000Z'
  vi.useFakeTimers()
  vi.setSystemTime(new Date(createdAt))
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

  const profiles = [
    { id: 1, name: 'programmer', routing_strategy: null },
    { id: 2, name: 'writer', routing_strategy: 'priority' },
  ]
  const replies = new Map<string, unknown>([
    ['/api/profiles', profiles],
    ['/api/profiles/active', { activeProfileId: 1 }],
    ['/api/fallback/routing', { strategy: 'fastest' }],
    ['/api/labcron/orquestador-perfil/claude', { perfilId: 1 }],
    ['/api/labcron/orquestador-perfil/codex', { perfilId: null }],
    ['/api/model-config/last-response', { lastResponse: null }],
  ])
  vi.stubGlobal('fetch', vi.fn(async (path: string) => Response.json(replies.get(path))))

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const row = (label: string) => [...container.querySelectorAll('dt')].find(dt => dt.textContent === label)!.parentElement!
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

  try {
    await act(async () => root.render(
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="en"><ModelStatus /></I18nProvider>
      </QueryClientProvider>,
    ))
    await tick(5)
    await tick(5)
    expect(row('Router profile').textContent).toMatch(/Active with programmer.*Fastest/)
    expect(row('Claude orchestrator').textContent).toContain('Active with programmer')
    expect(row('Claude orchestrator').querySelector('.bg-emerald-500[aria-hidden="true"]')).not.toBeNull()
    expect(row('Codex orchestrator').textContent).toContain('Off')
    expect(row('Codex orchestrator').querySelector('.bg-gray-400[aria-hidden="true"]')).not.toBeNull()
    expect(row('Last model to respond').textContent).toContain('No requests yet')
    expect(container.textContent).toContain('The list order is ignored')

    replies.set('/api/profiles/active', { activeProfileId: 2 })
    replies.set('/api/labcron/orquestador-perfil/claude', { perfilId: null })
    replies.set('/api/labcron/orquestador-perfil/codex', { perfilId: 2 })
    replies.set('/api/model-config/last-response', { lastResponse: { platform: 'custom', keyLabel: 'Relay', modelId: 'served-model', createdAt } })
    await tick(10_000)
    expect(row('Router profile').textContent).toMatch(/Active with writer.*By profile/)
    expect(row('Claude orchestrator').textContent).toContain('Off')
    expect(row('Codex orchestrator').textContent).toContain('Active with writer')
    expect(row('Last model to respond').textContent).toContain('Relay · served-model · 10 seconds ago')
    expect(container.textContent).not.toContain('The list order is ignored')

    replies.set('/api/profiles', [profiles[0]])
    replies.set('/api/profiles/active', { activeProfileId: null })
    await tick(10_000)
    expect(row('Router profile').textContent).toContain('Inactive')
    expect(row('Codex orchestrator').textContent).toContain('The selected profile no longer exists')
    expect(row('Last model to respond').querySelector('time')?.textContent).toBe('20 seconds ago')
  } finally {
    act(() => root.unmount())
    client.clear()
    container.remove()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})
