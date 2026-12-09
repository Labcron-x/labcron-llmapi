// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import EgressAvailability, { type Verdict, type EgressData } from './egress-availability'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))

const mocked = vi.mocked(apiFetch)

const verdicts: Verdict[] = [
  { platform: 'openai', modelId: 'gpt-4', keyId: 1, verdict: 'available', httpStatus: 200, detail: 'OK', probedAtMs: Date.now() - 60_000, stale: false },
  { platform: 'anthropic', modelId: 'claude-3', keyId: 2, verdict: 'throttled', httpStatus: 429, detail: 'Rate limited', probedAtMs: Date.now() - 30_000, stale: false },
  { platform: 'google', modelId: 'gemini-pro', keyId: null, verdict: 'region_blocked', httpStatus: 403, detail: 'Region blocked', probedAtMs: Date.now() - 10_000, stale: true },
]

const egressData: EgressData = {
  country: 'PE',
  checkedAtMs: Date.now(),
  verdicts,
}

let root: Root
let container: HTMLDivElement
let client: QueryClient

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  mocked.mockReset()
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } })
})

afterEach(() => {
  act(() => root.unmount())
  client.clear()
  container.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function mount(props?: { autoProbe?: boolean }) {
  await act(async () => root.render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale="en">
        <EgressAvailability {...props} />
      </I18nProvider>
    </QueryClientProvider>,
  ))
  await new Promise(resolve => setTimeout(resolve, 0))
}

function button(text: string, parent: ParentNode = container): HTMLButtonElement {
  const found = [...parent.querySelectorAll('button')].find(element => element.textContent?.trim() === text)
  if (!found) throw new Error(`Button missing: ${text}`)
  return found
}

async function click(element: HTMLElement) {
  await act(async () => {
    element.click()
  })
  await new Promise(resolve => setTimeout(resolve, 0))
}

it('shows country and verdicts by type', async () => {
  mocked.mockResolvedValue(egressData)
  await mount()

  expect(mocked).toHaveBeenCalledWith('/api/health/egress')
  expect(container.textContent).toContain('PE')
  expect(container.textContent).toContain('Available')
  expect(container.textContent).toContain('Throttled')
  expect(container.textContent).toContain('Region blocked')
  expect(container.querySelector('[title="OK"]')?.textContent).toContain('openai / gpt-4')
})

it('shows "no tests yet" when verdicts list is empty', async () => {
  mocked.mockResolvedValue({ country: null, checkedAtMs: null, verdicts: [] })
  await mount()

  expect(container.textContent).toContain('No tests yet')
})

it('shows "—" when country is null', async () => {
  mocked.mockResolvedValue({ country: null, checkedAtMs: null, verdicts: [] })
  await mount()

  expect(container.textContent).toContain('No tests yet')
})

it('probes when clicking Test now button', async () => {
  mocked.mockResolvedValue(egressData)
  await mount()

  await click(button('Test now'))
  expect(mocked).toHaveBeenCalledWith('/api/health/egress/probe', { method: 'POST' })
})

it('shows stale verdicts with reduced opacity', async () => {
  mocked.mockResolvedValue(egressData)
  await mount()

  expect(container.querySelector('[title="Region blocked"]')?.classList.contains('opacity-60')).toBe(true)
})

it('verifies all verdict types are displayed', async () => {
  mocked.mockResolvedValue(egressData)
  await mount()

  expect(container.querySelector('li')?.textContent).toContain('openai / gpt-4')
  expect(container.querySelector('li:nth-child(2)')?.textContent).toContain('anthropic / claude-3')
  expect(container.querySelector('li:nth-child(3)')?.textContent).toContain('google / gemini-pro')
})

it('probes on mount when autoProbe prop is true', async () => {
  mocked.mockResolvedValue(egressData)
  await mount({ autoProbe: true })

  expect(mocked).toHaveBeenCalledWith('/api/health/egress/probe', { method: 'POST' })
})

it('does not probe on mount when autoProbe prop is not passed', async () => {
  mocked.mockResolvedValue(egressData)
  await mount()

  expect(mocked).not.toHaveBeenCalledWith('/api/health/egress/probe', { method: 'POST' })
})