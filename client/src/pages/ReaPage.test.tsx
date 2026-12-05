// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReaStatus } from '@freellmapi/shared/rea.js'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import ReaPage from './ReaPage'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))

const mocked = vi.mocked(apiFetch)

function status(overrides: Partial<ReaStatus> = {}): ReaStatus {
  return {
    vendored: true,
    built: true,
    version: '7.0.0',
    upstream: {
      repo: 'https://github.com/morluto/rea.git',
      commit: 'f6819749d3fe341c949ebff572d8bb39d08e0887',
      commitDate: '2026-12-04T21:02:47+08:00',
      version: '7.0.0',
      license: 'MIT',
      copiedAt: '2026-12-04',
      method: 'git archive',
    },
    node: { current: '24.23.0', required: '^24.22.1', ok: true },
    available: true,
    build: { running: false, startedAt: null, finishedAt: null, ok: null, logTail: '' },
    mcp: { enabled: false, labcronMcpEnabled: true, running: false, tools: 0, error: null },
    ...overrides,
  }
}

let root: Root
let container: HTMLDivElement

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  mocked.mockReset()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

async function flush() {
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) })
}

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  act(() => root.render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale="en">
        <MemoryRouter>
          <ReaPage />
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  ))
  await flush()
}

function findButton(label: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')]
    .find(button => button.textContent?.includes(label)) as HTMLButtonElement | undefined
}

it('shows the Node warning and disables Build REA when node.ok is false', async () => {
  mocked.mockImplementation(async (path: string) => {
    if (path === '/api/rea/status') {
      return status({ node: { current: '22.0.0', required: '^24.22.1', ok: false }, available: false })
    }
    if (path === '/api/rea/mcp') return { enabled: false }
    throw new Error(`unexpected ${path}`)
  })

  await mount()

  expect(container.textContent).toContain('REA needs Node')
  expect(container.textContent).toContain('22.0.0')
  expect(findButton('Build REA')?.disabled).toBe(true)
})

it('posts the path and shows the JSON result', async () => {
  mocked.mockImplementation(async (path: string) => {
    if (path === '/api/rea/status') return status()
    if (path === '/api/rea/mcp') return { enabled: false }
    if (path === '/api/rea/agents') return []
    if (path === '/api/rea/analyze') {
      return { ok: true, durationMs: 12, result: { app: 'demo' } }
    }
    throw new Error(`unexpected ${path}`)
  })

  await mount()

  const input = container.querySelector('input[aria-label="Path"]') as HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
  await act(async () => {
    setter?.call(input, 'C:\\apps\\Demo')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })

  const analyzeButton = findButton('Analyze')
  await act(async () => { analyzeButton?.click() })
  await flush()

  expect(mocked).toHaveBeenCalledWith(
    '/api/rea/analyze',
    expect.objectContaining({ method: 'POST', body: JSON.stringify({ path: 'C:\\apps\\Demo' }) }),
  )
  expect(container.textContent).toContain('"app": "demo"')
})

it('shows only the not-included notice when vendored is false', async () => {
  mocked.mockImplementation(async (path: string) => {
    if (path === '/api/rea/status') {
      return status({ vendored: false, built: false, available: false, upstream: null })
    }
    throw new Error(`unexpected ${path}`)
  })

  await mount()

  expect(container.textContent).toContain('REA is not included in this installation.')
  expect(container.textContent).not.toContain('Build REA')
  expect(container.textContent).not.toContain('Quick analysis')
})

it('refreshes MCP status after toggling and while waiting for an agent', async () => {
  let enabled = false
  let running = false
  mocked.mockImplementation(async (path: string, options?: RequestInit) => {
    if (path === '/api/rea/status') {
      return status({ mcp: { ...status().mcp, enabled, running, tools: running ? 274 : 0 } })
    }
    if (path === '/api/rea/mcp') {
      if (options?.method === 'PUT') enabled = JSON.parse(String(options.body)).enabled
      return { enabled }
    }
    if (path === '/api/rea/agents') return []
    throw new Error(`unexpected ${path}`)
  })

  await mount()

  const toggle = container.querySelector<HTMLElement>('[role="switch"]')!
  const statusRequests = () => mocked.mock.calls.filter(([path]) => path === '/api/rea/status').length
  expect(statusRequests()).toBe(1)

  await act(async () => { toggle.click() })
  await flush()
  expect(statusRequests()).toBe(2)
  expect(container.textContent).toContain(
    'Starts when an agent connected to the Labcron MCP requests its tools',
  )

  running = true
  await act(async () => {
    await vi.waitFor(() => expect(statusRequests()).toBeGreaterThan(2), { timeout: 3000 })
  })
  await flush()
  expect(container.textContent).toContain('Running: Yes · Tools: 274')

  const requestsBeforeDisabling = statusRequests()
  await act(async () => { toggle.click() })
  await flush()
  expect(statusRequests()).toBeGreaterThan(requestsBeforeDisabling)
  expect(container.textContent).not.toContain('Running: Yes')
})

it('keeps polling while MCP is running with zero tools until the list arrives', async () => {
  let tools = 0
  mocked.mockImplementation(async (path: string) => {
    if (path === '/api/rea/status') {
      return status({ mcp: { ...status().mcp, enabled: true, running: true, tools } })
    }
    if (path === '/api/rea/mcp') return { enabled: true }
    if (path === '/api/rea/agents') return []
    throw new Error(`unexpected ${path}`)
  })

  await mount()

  const statusRequests = () => mocked.mock.calls.filter(([path]) => path === '/api/rea/status').length
  expect(container.textContent).toContain('Running: Yes · Tools: 0')
  const initial = statusRequests()

  tools = 274
  await act(async () => {
    await vi.waitFor(() => expect(statusRequests()).toBeGreaterThan(initial), { timeout: 3000 })
  })
  await flush()
  expect(container.textContent).toContain('Running: Yes · Tools: 274')
})
