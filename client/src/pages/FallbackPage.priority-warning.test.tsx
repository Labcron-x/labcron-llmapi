// @vitest-environment jsdom
//
// T98: warning about availability filter missing in Priority mode.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nProvider } from '@/i18n'
import FallbackPage from './FallbackPage'

const apiFetchMock = vi.fn()
vi.mock('@/lib/api', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
}))
vi.mock('@/components/getting-started', () => ({ GettingStarted: () => null }))
vi.mock('@/components/chain-manager', () => ({ ChainManager: () => null }))
vi.mock('@/components/penalty-inspector', () => ({ PenaltyInspector: () => null }))
vi.mock('@/components/reliability-floor-control', () => ({ ReliabilityFloorControl: () => null }))
vi.mock('@/components/provider-moment-control', () => ({ ProviderMomentControl: () => null }))

let root: Root
let container: HTMLDivElement

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  apiFetchMock.mockReset()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

async function flush(ticks = 6) {
  for (let i = 0; i < ticks; i++) {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0))
    })
  }
}

async function mountPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="en">
          <MemoryRouter initialEntries={['/models/chat']}>
            <FallbackPage />
          </MemoryRouter>
        </I18nProvider>
      </QueryClientProvider>,
    )
  })
}

function mockResponses(overrides: Record<string, unknown> = {}) {
  apiFetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const key = `${url} ${init?.method ?? 'GET'}`
    if (key in overrides) return overrides[key]
    switch (url) {
      case '/api/profiles/active':
        return { activeProfileId: null }
      case '/api/profiles':
        return [{ id: 1, name: 'Default', type: 'default' }]
      case '/api/fallback':
        return []
      case '/api/fallback/routing':
        return { strategy: 'priority', scores: [] }
      case '/api/fallback/token-usage':
        return { totalBudget: 0, totalUsed: 0, models: [] }
      case '/api/fallback/rate-limit-usage':
        return { rows: [] }
      case '/api/keys':
        return []
      case '/api/settings/api-key':
        return { apiKey: 'test-key' }
      default:
        return {}
    }
  })
}

describe('FallbackPage priority availability warning (T98)', () => {
  it('shows alert with warning message and button when strategy is priority', async () => {
    localStorage.setItem('labcron.setup.completed', '1')
    mockResponses()

    await mountPage()
    await flush()

    const alert = container.querySelector('[role="alert"]')
    expect(alert).not.toBeNull()
    expect(alert?.textContent).toContain('skips the availability filter')

    const button = alert?.querySelector('button')
    expect(button).not.toBeNull()
    expect(button?.textContent).toBe('Use Labcron IA Adaptativo')
  })

  it('sends PUT to /api/fallback/routing with strategy: labcron when button is clicked', async () => {
    localStorage.setItem('labcron.setup.completed', '1')
    mockResponses({
      '/api/fallback/routing PUT': { strategy: 'labcron', scores: [] },
    })

    await mountPage()
    await flush()

    const button = container.querySelector('[role="alert"] button')
    await act(async () => {
      button?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()

    const putCall = apiFetchMock.mock.calls.find(call =>
      call[0] === '/api/fallback/routing' && call[1]?.method === 'PUT',
    )
    expect(putCall).not.toBeUndefined()
    const body = JSON.parse((putCall as unknown as [string, { method: string; body: string }])[1].body)
    expect(body.strategy).toBe('labcron')
  })

  it('does not show alert when strategy is labcron', async () => {
    localStorage.setItem('labcron.setup.completed', '1')
    mockResponses({
      '/api/fallback/routing GET': { strategy: 'labcron', scores: [] },
    })

    await mountPage()
    await flush()

    const alert = container.querySelector('[role="alert"]')
    expect(alert).toBeNull()
  })

  it('global automática pero cadena activa en orden manual: avisa y el botón la pone en heredar', async () => {
    localStorage.setItem('labcron.setup.completed', '1')
    mockResponses({
      '/api/fallback/routing GET': { strategy: 'labcron', scores: [] },
      '/api/profiles/active GET': { activeProfileId: 1 },
      '/api/profiles GET': [{ id: 1, name: 'Default', type: 'default', routing_strategy: 'priority' }],
      '/api/profiles/1 PUT': {},
      '/api/fallback?profile=1 GET': [],
    })

    await mountPage()
    await flush()

    const alert = container.querySelector('[role="alert"]')
    expect(alert?.textContent).toContain('The active chain “Default”')
    await act(async () => {
      alert?.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    const put = apiFetchMock.mock.calls.find(c => c[0] === '/api/profiles/1' && c[1]?.method === 'PUT')
    expect(JSON.parse((put as unknown as [string, { body: string }])[1].body)).toEqual({ routing_strategy: null })
  })
})