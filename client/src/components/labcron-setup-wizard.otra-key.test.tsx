// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import { ProveedoresPasoAPaso } from './labcron-setup-wizard'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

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

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  setter.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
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

describe('ProveedoresPasoAPaso — T28 añadir otra key', () => {
  it('muestra una fila por key con maskedKey, label distinto del proveedor y su estado (sin keyless)', async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path.startsWith('/api/analytics')) return []
      return {}
    })

    await mount([
      { id: 1, platform: 'groq', label: 'Groq', maskedKey: 'gsk_…1111', status: 'healthy', enabled: true },
      { id: 2, platform: 'groq', label: 'Trabajo', maskedKey: 'gsk_…2222', status: 'rate_limited', enabled: true },
      { id: 3, platform: 'groq', label: 'Vieja', maskedKey: 'gsk_…3333', status: 'invalid', enabled: false },
      { id: 4, platform: 'groq', keyless: true, maskedKey: 'keyless', status: 'healthy', enabled: true },
    ])

    const groqCell = rowForProvider('Groq')
    const items = [...groqCell.querySelectorAll('li')]
    expect(items).toHaveLength(3)
    expect(items[0]!.textContent).toContain('gsk_…1111')
    expect(items[0]!.textContent).toContain('Correcta')
    expect(items[0]!.textContent).not.toContain('Groq')

    expect(items[1]!.textContent).toContain('gsk_…2222')
    expect(items[1]!.textContent).toContain('Trabajo')
    expect(items[1]!.textContent).toContain('Límite alcanzado')

    expect(items[2]!.textContent).toContain('gsk_…3333')
    expect(items[2]!.textContent).toContain('Vieja')
    expect(items[2]!.textContent).toContain('Deshabilitada')
  })

  it('al pulsar "Añadir otra key" muestra el aviso de suma (singular y plural) y Cancelar cierra sin llamar a la API', async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path.startsWith('/api/analytics')) return []
      return {}
    })

    await mount([
      { id: 1, platform: 'groq', maskedKey: 'gsk_…1111', status: 'healthy', enabled: true },
    ])

    const groqCell = rowForProvider('Groq')
    const btnAdd = [...groqCell.querySelectorAll('button')].find(b => b.textContent?.includes('Añadir otra key'))!
    expect(btnAdd).toBeDefined()

    await act(async () => { btnAdd.click() })
    await flush()

    expect(groqCell.textContent).toContain('Nueva key para Groq. Se suma a la que ya tienes; no reemplaza ninguna.')
    expect(groqCell.textContent).toContain('Añadir key')

    const callsBeforeCancel = vi.mocked(apiFetch).mock.calls.length
    const btnCancel = [...groqCell.querySelectorAll('button')].find(b => b.textContent?.includes('Cancelar'))!
    await act(async () => { btnCancel.click() })
    await flush()

    expect(groqCell.querySelector('form')).toBeNull()
    expect(vi.mocked(apiFetch).mock.calls.length).toBe(callsBeforeCancel)

    await mount([
      { id: 1, platform: 'groq', maskedKey: 'gsk_…1111', status: 'healthy', enabled: true },
      { id: 2, platform: 'groq', maskedKey: 'gsk_…2222', status: 'healthy', enabled: true },
    ])
    const groqCell2 = rowForProvider('Groq')
    const btnAdd2 = [...groqCell2.querySelectorAll('button')].find(b => b.textContent?.includes('Añadir otra key'))!
    await act(async () => { btnAdd2.click() })
    await flush()
    expect(groqCell2.textContent).toContain('Nueva key para Groq. Se suma a las 2 que ya tienes; no reemplaza ninguna.')
  })

  it('proveedor normal con key: envía POST /api/keys y tras refrescar aparece una fila más', async () => {
    const initialKeys: WizardKey[] = [
      { id: 1, platform: 'groq', maskedKey: 'gsk_…1111', status: 'healthy', enabled: true },
    ]
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path.startsWith('/api/analytics')) return []
      if (path === '/api/keys') return { id: 99 }
      return {}
    })

    await mount(initialKeys)

    const groqCell = rowForProvider('Groq')
    const btnAdd = [...groqCell.querySelectorAll('button')].find(b => b.textContent?.includes('Añadir otra key'))!
    await act(async () => { btnAdd.click() })
    await flush()

    const input = groqCell.querySelector('input[aria-label="Key de Groq"]') as HTMLInputElement
    await act(async () => { setInputValue(input, 'gsk_nueva_key_123456') })

    const submit = groqCell.querySelector('button[type="submit"]') as HTMLButtonElement
    expect(submit.disabled).toBe(false)
    await act(async () => { submit.click() })
    await flush()

    expect(vi.mocked(apiFetch)).toHaveBeenCalledWith('/api/keys', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ platform: 'groq', key: 'gsk_nueva_key_123456' }),
    }))
    expect(vi.mocked(apiFetch)).toHaveBeenCalledWith('/api/health/check/99', { method: 'POST' })
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Groq: key añadida')
    expect(groqCell.querySelector('form')).toBeNull()

    await mount([
      ...initialKeys,
      { id: 99, platform: 'groq', maskedKey: 'gsk_…3456', status: 'healthy', enabled: true },
    ])
    const itemsAfter = [...rowForProvider('Groq').querySelectorAll('li')]
    expect(itemsAfter).toHaveLength(2)
    expect(itemsAfter[1]!.textContent).toContain('gsk_…3456')
  })

  it('CUSTOM_PAGADOS con key (ChatGPT): no pide modelo, envía POST /api/keys/custom sin model, y con 409 muestra error sin cerrar', async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path.startsWith('/api/analytics')) return []
      if (path === '/api/keys/custom') {
        const err = Object.assign(new Error('this endpoint already has that key'), { status: 409 })
        throw err
      }
      return {}
    })

    await mount([
      { id: 10, platform: 'custom', label: 'ChatGPT', maskedKey: 'sk-…aaaa', status: 'healthy', enabled: true },
    ])

    const chatCell = rowForProvider('ChatGPT (OpenAI)')
    const btnAdd = [...chatCell.querySelectorAll('button')].find(b => b.textContent?.includes('Añadir otra key'))!
    await act(async () => { btnAdd.click() })
    await flush()

    expect(chatCell.textContent).not.toContain('Buscar mis modelos')
    expect(chatCell.querySelector('input[aria-label="Modelo de OpenAI"]')).toBeNull()

    const input = chatCell.querySelector('input[aria-label="Key de ChatGPT (OpenAI)"]') as HTMLInputElement
    await act(async () => { setInputValue(input, 'sk-duplicada-123456') })

    const submit = chatCell.querySelector('button[type="submit"]') as HTMLButtonElement
    await act(async () => { submit.click() })
    await flush()

    const customCall = vi.mocked(apiFetch).mock.calls.find(c => c[0] === '/api/keys/custom')
    expect(customCall).toBeDefined()
    const payload = JSON.parse((customCall![1] as RequestInit).body as string)
    expect(payload).toEqual({
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-duplicada-123456',
      label: 'ChatGPT',
    })
    expect(payload).not.toHaveProperty('model')
    expect(payload).not.toHaveProperty('models')
    expect(payload).not.toHaveProperty('displayName')

    expect(chatCell.querySelector('form')).not.toBeNull()
    expect(chatCell.textContent).toContain('Esa key ya está guardada en ChatGPT (OpenAI).')
  })

  it('oculta etiquetas que repiten al proveedor (electronhub, agnes, cohere) y muestra otras como "cuenta 2"', async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path.startsWith('/api/analytics')) return []
      return {}
    })

    await mount([
      { id: 1, platform: 'electronhub', label: 'electronhub', maskedKey: 'eh_…1111', status: 'healthy', enabled: true },
      { id: 2, platform: 'agnes', label: 'agnes', maskedKey: 'ag_…2222', status: 'healthy', enabled: true },
      { id: 3, platform: 'cohere', label: 'cohere', maskedKey: 'co_…3333', status: 'healthy', enabled: true },
      { id: 4, platform: 'cohere', label: 'cuenta 2', maskedKey: 'co_…4444', status: 'healthy', enabled: true },
    ])

    const ehItem = rowForProvider('ElectronHub').querySelector('li')!
    expect(ehItem.textContent).toContain('eh_…1111')
    expect(ehItem.textContent).not.toContain('electronhub')

    const agnesItem = rowForProvider('Agnes AI').querySelector('li')!
    expect(agnesItem.textContent).toContain('ag_…2222')
    expect(agnesItem.textContent).not.toContain('agnes')

    const cohereItems = [...rowForProvider('Cohere').querySelectorAll('li')]
    expect(cohereItems).toHaveLength(2)
    expect(cohereItems[0]!.textContent).toContain('co_…3333')
    expect(cohereItems[0]!.textContent).not.toContain('cohere')
    expect(cohereItems[1]!.textContent).toContain('co_…4444')
    expect(cohereItems[1]!.textContent).toContain('cuenta 2')
  })
})
