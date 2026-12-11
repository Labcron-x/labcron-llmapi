// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import { LabcronSetupWizard, ProveedoresPasoAPaso } from './labcron-setup-wizard'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock('@/components/keys/discover-models-dialog', () => ({
  DiscoverModelsDialog: ({ open }: { open: boolean }) => (open ? <div role="dialog" /> : null),
}))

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
  account?: string | null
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

describe('ProveedoresPasoAPaso — cuenta de key', () => {
  it('una key con account: "a@b.com" muestra "- a@b.com"', async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path.startsWith('/api/analytics')) return []
      return {}
    })

    await mount([
      { id: 1, platform: 'groq', maskedKey: 'gsk_…1111', status: 'healthy', enabled: true, account: 'a@b.com' },
    ])

    const groqCell = rowForProvider('Groq')
    const items = [...groqCell.querySelectorAll('li')]
    expect(items[0]!.textContent).toContain('- a@b.com')
  })

  it('una key sin cuenta no muestra el account', async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path.startsWith('/api/analytics')) return []
      return {}
    })

    await mount([
      { id: 1, platform: 'groq', maskedKey: 'gsk_…1111', status: 'healthy', enabled: true },
    ])

    const groqCell = rowForProvider('Groq')
    const items = [...groqCell.querySelectorAll('li')]
    expect(items[0]!.textContent).not.toContain('- gsk_…1111')
  })

  it('"Editar cuenta" abre el input con el valor actual', async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path.startsWith('/api/analytics')) return []
      return {}
    })

    await mount([
      { id: 1, platform: 'groq', maskedKey: 'gsk_…1111', status: 'healthy', enabled: true, account: 'a@b.com' },
    ])

    const groqCell = rowForProvider('Groq')
    const btnEdit = groqCell.querySelector('button[aria-label="Editar cuenta"]') as HTMLButtonElement
    expect(btnEdit).toBeDefined()

    await act(async () => { btnEdit.click() })
    await flush()

    const input = groqCell.querySelector('input[aria-label="Cuenta de esta key"]') as HTMLInputElement
    expect(input).toBeDefined()
    expect(input.value).toBe('a@b.com')
  })

  it('Guardar llama a PATCH /api/keys/<id> con {"account":"nuevo@c.com"}', async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path.startsWith('/api/analytics')) return []
      return {}
    })

    await mount([
      { id: 42, platform: 'groq', maskedKey: 'gsk_…1111', status: 'healthy', enabled: true, account: 'a@b.com' },
    ])

    const groqCell = rowForProvider('Groq')
    const btnEdit = groqCell.querySelector('button[aria-label="Editar cuenta"]') as HTMLButtonElement
    await act(async () => { btnEdit.click() })
    await flush()

    const input = groqCell.querySelector('input[aria-label="Cuenta de esta key"]') as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    setter.call(input, 'nuevo@c.com')
    input.dispatchEvent(new Event('input', { bubbles: true }))

    const btnGuardar = [...groqCell.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Guardar')!
    await act(async () => { btnGuardar.click() })
    await flush()

    expect(vi.mocked(apiFetch)).toHaveBeenCalledWith('/api/keys/42', expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ account: 'nuevo@c.com' }),
    }))
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Cuenta guardada')
  })

  it('Escape cierra la edición sin llamar al servidor', async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path.startsWith('/api/analytics')) return []
      return {}
    })

    await mount([
      { id: 1, platform: 'groq', maskedKey: 'gsk_…1111', status: 'healthy', enabled: true, account: 'a@b.com' },
    ])

    const groqCell = rowForProvider('Groq')
    const btnEdit = groqCell.querySelector('button[aria-label="Editar cuenta"]') as HTMLButtonElement
    await act(async () => { btnEdit.click() })
    await flush()

    const input = groqCell.querySelector('input[aria-label="Cuenta de esta key"]') as HTMLInputElement
    const callsBefore = vi.mocked(apiFetch).mock.calls.length
    await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    await flush()

    expect(vi.mocked(apiFetch).mock.calls.length).toBe(callsBefore)
    expect(groqCell.querySelector('button[aria-label="Editar cuenta"]')).not.toBeNull()
    expect(groqCell.querySelector('input[aria-label="Cuenta de esta key"]')).toBeNull()
  })

  it('una key sin cuenta muestra "Agregar cuenta"', async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path.startsWith('/api/analytics')) return []
      return {}
    })

    await mount([
      { id: 1, platform: 'groq', maskedKey: 'gsk_…1111', status: 'healthy', enabled: true },
    ])

    const groqCell = rowForProvider('Groq')
    const btnEdit = groqCell.querySelector('button[aria-label="Agregar cuenta"]') as HTMLButtonElement
    expect(btnEdit).toBeDefined()
  })

  it('solo puede haber una fila en edición a la vez', async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path.startsWith('/api/analytics')) return []
      return {}
    })

    await mount([
      { id: 1, platform: 'groq', maskedKey: 'gsk_…1111', status: 'healthy', enabled: true, account: 'a@b.com' },
      { id: 2, platform: 'google', maskedKey: 'gemini-…2222', status: 'healthy', enabled: true, account: 'b@c.com' },
    ])

    const groqCell = rowForProvider('Groq')
    const googleCell = rowForProvider('Gemini (Google AI Studio)')

    const btnEdit1 = groqCell.querySelector('button[aria-label="Editar cuenta"]') as HTMLButtonElement
    await act(async () => { btnEdit1.click() })
    await flush()

    expect(groqCell.querySelector('input[aria-label="Cuenta de esta key"]')).toBeDefined()
    expect(googleCell.querySelector('button[aria-label="Editar cuenta"]')?.hasAttribute('disabled')).toBeFalsy()

    const btnEdit2 = googleCell.querySelector('button[aria-label="Editar cuenta"]') as HTMLButtonElement
    await act(async () => { btnEdit2.click() })
    await flush()

    expect(googleCell.querySelector('input[aria-label="Cuenta de esta key"]')).toBeDefined()
    expect(groqCell.querySelector('input[aria-label="Cuenta de esta key"]')).toBeNull()
  })
})

describe('LabcronSetupWizard — PegarKey con cuenta', () => {
  async function abrirFormularioClaude() {
    act(() => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <I18nProvider initialLocale="es">
              <LabcronSetupWizard onFinish={() => {}} />
            </I18nProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      )
    })
    await flush()
    const filtro = [...container.querySelectorAll('button')].find(b => b.textContent?.startsWith('Proveedores con suscripción'))!
    await act(async () => { filtro.click() })
    const encabezado = [...container.querySelectorAll('tr')].find(fila => fila.cells[0]?.textContent?.startsWith('Claude (Anthropic)'))!
    const fila = encabezado.nextElementSibling!
    const pegar = [...fila.querySelectorAll('button')].find(b => b.textContent === 'Pegar key')!
    await act(async () => { pegar.click() })
    const form = fila.querySelector('form')!
    return {
      fila,
      form,
      key: form.querySelector<HTMLInputElement>('input[type="password"]')!,
      cuenta: form.querySelector<HTMLInputElement>('input[aria-label="Cuenta (opcional)"]')!,
      guardar: form.querySelector<HTMLButtonElement>('button[type="submit"]')!,
    }
  }

  async function escribir(input: HTMLInputElement, value: string) {
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }

  beforeEach(() => {
    localStorage.setItem('labcron.setup.step', '1')
  })

  afterEach(() => {
    localStorage.clear()
  })

  it('al pegar una key de Claude con cuenta, el POST a /api/keys/custom lleva account', async () => {
    vi.mocked(apiFetch).mockImplementation(async path => {
      if (path === '/api/keys/custom') return { keyId: 42 }
      if (path === '/api/health/check/42') return { keyId: 42, status: 'healthy' }
      return []
    })

    const { key, cuenta, guardar } = await abrirFormularioClaude()
    await escribir(key, 'sk-ant-clave-123456')
    await escribir(cuenta, '  mi-correo@x.com  ')
    await act(async () => { guardar.click() })
    await flush()

    const post = vi.mocked(apiFetch).mock.calls.find(c => c[0] === '/api/keys/custom')
    expect(post).toBeDefined()
    expect(JSON.parse((post![1] as RequestInit).body as string)).toEqual({
      baseUrl: 'https://api.anthropic.com/v1',
      apiKey: 'sk-ant-clave-123456',
      label: 'Claude',
      account: 'mi-correo@x.com',
    })
  })

  it('al pegar una key sin cuenta, el body no trae account', async () => {
    vi.mocked(apiFetch).mockImplementation(async path => {
      if (path === '/api/keys/custom') return { keyId: 42 }
      if (path === '/api/health/check/42') return { keyId: 42, status: 'healthy' }
      return []
    })

    const { key, guardar } = await abrirFormularioClaude()
    await escribir(key, 'sk-ant-clave-123456')
    await act(async () => { guardar.click() })
    await flush()

    const post = vi.mocked(apiFetch).mock.calls.find(c => c[0] === '/api/keys/custom')
    expect(post).toBeDefined()
    const body = JSON.parse((post![1] as RequestInit).body as string)
    expect(body).toEqual({ baseUrl: 'https://api.anthropic.com/v1', apiKey: 'sk-ant-clave-123456', label: 'Claude' })
    expect(body).not.toHaveProperty('account')
  })

  it('con dos campos (Groq), el POST a /api/keys lleva account si hay texto', async () => {
    localStorage.setItem('labcron.setup.step', '1')
    act(() => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <I18nProvider initialLocale="es">
              <LabcronSetupWizard onFinish={() => {}} />
            </I18nProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      )
    })
    await flush()
    const encabezado = [...container.querySelectorAll('tr')].find(fila => fila.cells[0]?.textContent?.startsWith('Groq'))!
    const fila = encabezado.nextElementSibling!
    const pegar = [...fila.querySelectorAll('button')].find(b => b.textContent === 'Pegar key')!
    await act(async () => { pegar.click() })
    const form = fila.querySelector('form')!
    const key = form.querySelector<HTMLInputElement>('input[type="password"]')!
    const cuenta = form.querySelector<HTMLInputElement>('input[aria-label="Cuenta (opcional)"]')!

    await escribir(key, 'gsk_clave_larga_123456')
    await escribir(cuenta, 'usuario-groq')
    await act(async () => { (form.querySelector<HTMLButtonElement>('button[type="submit"]')!).click() })
    await flush()

    const post = vi.mocked(apiFetch).mock.calls.find(c => c[0] === '/api/keys' && (c[1] as RequestInit)?.method === 'POST')
    expect(post).toBeDefined()
    expect(JSON.parse((post![1] as RequestInit).body as string)).toEqual({ platform: 'groq', key: 'gsk_clave_larga_123456', account: 'usuario-groq' })
  })
})