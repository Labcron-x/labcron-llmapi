// @vitest-environment jsdom
//
// T65: the 'priority' strategy is labelled "By profile (<active profile name>)"
// in the panel and in the wizard, with a link to /perfiles-modelos.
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

describe('FallbackPage "By profile" strategy label (T65)', () => {
  it('shows "By profile (Default)" when activeProfileId is null and strategy is priority', async () => {
    localStorage.setItem('labcron.setup.completed', '1')
    mockResponses()

    await mountPage()
    await vi.waitFor(() => {
      const pill = [...container.querySelectorAll('button')]
        .find(b => b.textContent?.includes('By profile'))
      expect(pill?.textContent).toBe('By profile (Default)')
    })
    await flush()

    // The link to /perfiles-modelos is present in the hint paragraph.
    expect(container.querySelector('a[href="/perfiles-modelos"]')).not.toBeNull()
    expect(container.querySelector('a[href="/perfiles-modelos"]')?.textContent).toBe('Model profiles')
  })

  it('shows the active profile name in the pill when activeProfileId is set', async () => {
    localStorage.setItem('labcron.setup.completed', '1')
    mockResponses({
      '/api/profiles/active GET': { activeProfileId: 2 },
      '/api/profiles GET': [
        { id: 1, name: 'Default', type: 'default' },
        { id: 2, name: 'programador', type: 'custom' },
      ],
      '/api/fallback?profile=2 GET': [],
    })

    await mountPage()
    await vi.waitFor(() => {
      const pill = [...container.querySelectorAll('button')]
        .find(b => b.textContent?.includes('By profile'))
      expect(pill?.textContent).toBe('By profile (programador)')
    })
  })

  it('shows "By profile" without a name when the profile list is not loaded yet', async () => {
    localStorage.setItem('labcron.setup.completed', '1')
    // Simulate the profile list not being loaded: return a non-array so the guard skips the name.
    mockResponses({
      '/api/profiles GET': {},
    })

    await mountPage()
    await flush()
    const pill = [...container.querySelectorAll('button')].find(b => b.textContent?.includes('By profile'))
    expect(pill?.textContent).toBe('By profile')
  })
})
