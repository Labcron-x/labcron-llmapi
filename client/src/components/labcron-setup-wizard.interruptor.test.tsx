// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import { ProveedoresPasoAPaso } from './labcron-setup-wizard'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

type WizardKey = {
  id?: number
  keyless?: boolean
  platform?: string
  label?: string
  maskedKey?: string
  status?: string
  enabled?: boolean
  lastHealthError?: string | null
  autoHealthCheck?: boolean
}

let root: Root
let container: HTMLDivElement
let client: QueryClient

beforeAll(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  vi.mocked(apiFetch).mockReset()
  vi.mocked(toast.success).mockReset()
  vi.mocked(toast.error).mockReset()
  vi.mocked(toast.info).mockReset()
})

afterEach(() => {
  act(() => root.unmount())
  client.clear()
  container.remove()
})

async function flush() {
  for (let i = 0; i < 3; i++) {
    await act(async () => { await new Promise(r => setTimeout(r, 0)) })
  }
}

async function mount(keys: WizardKey[]) {
  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <ProveedoresPasoAPaso keys={keys} />
      </QueryClientProvider>,
    )
  })
  await flush()
}

function rowForProvider(namePrefix: string): HTMLElement {
  const rows = [...container.querySelectorAll('tr')]
  const headerIdx = rows.findIndex(tr => tr.textContent?.includes(namePrefix))
  expect(headerIdx).toBeGreaterThanOrEqual(0)
  return rows[headerIdx + 1]!
}

describe('ProveedoresPasoAPaso — interruptor de key', () => {
  it('una key encendida muestra el interruptor marcado', async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path.startsWith('/api/analytics')) return []
      return {}
    })

    await mount([
      { id: 1, platform: 'groq', maskedKey: 'gsk_…1111', status: 'healthy', enabled: true },
    ])

    const groqCell = rowForProvider('Groq')
    const items = [...groqCell.querySelectorAll('li')]
    const switchEl = items[0]!.querySelector('input[type="checkbox"]') as HTMLInputElement
    expect(switchEl).toBeDefined()
    expect(switchEl.checked).toBe(true)
  })

  it('al pulsar el interruptor encendido, llama a PATCH /api/keys/<id> con {"enabled":false}', async () => {
    vi.mocked(apiFetch).mockReset()
    vi.mocked(toast.success).mockReset()
    const mockImpl = async (path: string) => {
      if (path.startsWith('/api/keys/')) return {}
      if (path.startsWith('/api/analytics')) return []
      return {}
    }
    vi.mocked(apiFetch).mockImplementation(mockImpl)

    await mount([
      { id: 42, platform: 'groq', maskedKey: 'gsk_…1111', status: 'healthy', enabled: true },
    ])

    const groqCell = rowForProvider('Groq')
    const items = [...groqCell.querySelectorAll('li')]
    const switchEl = items[0]!.querySelector('input[type="checkbox"]') as HTMLInputElement

    await act(async () => { switchEl.click() })
    await flush()

    expect(vi.mocked(apiFetch)).toHaveBeenCalledWith('/api/keys/42', expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ enabled: false }),
    }))
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Groq: key apagada')
  })

  it('una key con enabled: false muestra el interruptor sin marcar y "Deshabilitada"', async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path.startsWith('/api/analytics')) return []
      return {}
    })

    await mount([
      { id: 3, platform: 'groq', maskedKey: 'gsk_…3333', status: 'invalid', enabled: false },
    ])

    const groqCell = rowForProvider('Groq')
    const items = [...groqCell.querySelectorAll('li')]
    const switchEl = items[0]!.querySelector('input[type="checkbox"]') as HTMLInputElement
    expect(switchEl).toBeDefined()
    expect(switchEl.checked).toBe(false)
    expect(items[0]!.textContent).toContain('Deshabilitada')
  })

  it('al pulsar el interruptor apagado, llama a PATCH con {"enabled":true}', async () => {
    vi.mocked(apiFetch).mockReset()
    vi.mocked(toast.success).mockReset()
    const mockImpl = async (path: string) => {
      if (path.startsWith('/api/keys/')) return {}
      if (path.startsWith('/api/analytics')) return []
      return {}
    }
    vi.mocked(apiFetch).mockImplementation(mockImpl)

    await mount([
      { id: 99, platform: 'groq', maskedKey: 'gsk_…1111', status: 'healthy', enabled: false },
    ])

    const groqCell = rowForProvider('Groq')
    const items = [...groqCell.querySelectorAll('li')]
    const switchEl = items[0]!.querySelector('input[type="checkbox"]') as HTMLInputElement

    await act(async () => { switchEl.click() })
    await flush()

    expect(vi.mocked(apiFetch)).toHaveBeenCalledWith('/api/keys/99', expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ enabled: true }),
    }))
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Groq: key encendida')
  })
})