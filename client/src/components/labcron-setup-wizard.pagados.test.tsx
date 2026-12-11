// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { LabcronSetupWizard } from './labcron-setup-wizard'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock('@/components/keys/discover-models-dialog', () => ({
  DiscoverModelsDialog: ({ open, endpoint }: { open: boolean; endpoint: { keyId: number } }) =>
    open && <div role="dialog" data-key-id={endpoint.keyId} />,
}))

const aviso = 'Al guardar se verifica la key. Después eliges los modelos que quieres usar.'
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
  localStorage.setItem('labcron.setup.step', '1')
})

afterEach(() => {
  act(() => root.unmount())
  client.clear()
  container.remove()
  localStorage.clear()
})

async function flush() {
  for (let i = 0; i < 3; i++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  }
}

async function abrirFormulario(nombre: string, conSuscripcion = true) {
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

  if (conSuscripcion) {
    const filtro = [...container.querySelectorAll('button')].find(b => b.textContent?.startsWith('Proveedores con suscripción'))!
    await act(async () => { filtro.click() })
  }
  const encabezado = [...container.querySelectorAll('tr')].find(fila => fila.cells[0]?.textContent?.startsWith(nombre))!
  const fila = encabezado.nextElementSibling!
  const pegar = [...fila.querySelectorAll('button')].find(button => button.textContent === 'Pegar key')!
  await act(async () => { pegar.click() })

  const form = fila.querySelector('form')!
  return { fila, form, key: form.querySelector<HTMLInputElement>('input[type="password"]')!, guardar: form.querySelector<HTMLButtonElement>('button[type="submit"]')! }
}

async function escribirKey(input: HTMLInputElement, value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function posts() {
  return vi.mocked(apiFetch).mock.calls.filter(([, options]) => options?.method === 'POST')
}

describe('LabcronSetupWizard — keys de pago', () => {
  it.each([
    ['Claude (Anthropic)', 'healthy', 'Claude', 'https://api.anthropic.com/v1'],
    ['ChatGPT (OpenAI)', 'healthy', 'ChatGPT', 'https://api.openai.com/v1'],
    ['Claude (Anthropic)', 'invalid', 'Claude', 'https://api.anthropic.com/v1'],
  ])('guarda %s y muestra el resultado de la verificación (%s)', async (nombre, status, label, baseUrl) => {
    let checkCompleto = false
    let terminarCheck!: () => void
    const checkPendiente = new Promise<void>(resolve => { terminarCheck = resolve })
    vi.mocked(apiFetch).mockImplementation(async path => {
      if (path === '/api/keys/custom') return { keyId: 42 }
      if (path === '/api/health/check/42') {
        await checkPendiente
        checkCompleto = true
        return { keyId: 42, status }
      }
      if (path === '/api/keys' && checkCompleto) return [{ id: 42, platform: 'custom', label, status, enabled: true }]
      return []
    })

    const { fila, form, key, guardar } = await abrirFormulario(nombre)
    expect(form.textContent).toContain(aviso)
    expect(form.textContent).not.toMatch(/Buscar mis modelos|Elige o escribe el modelo/)
    expect([...form.querySelectorAll('input, select')]).toHaveLength(2)
    expect(guardar.textContent?.trim()).toBe('Guardar')
    expect(guardar.disabled).toBe(true)

    await escribirKey(key, '  sk-key-de-prueba  ')
    expect(guardar.disabled).toBe(false)
    await act(async () => { guardar.click() })

    const call0 = posts()[0]
    expect(call0[0]).toBe('/api/keys/custom')
    expect((call0[1] as RequestInit).method).toBe('POST')
    const body1 = JSON.parse((call0[1] as RequestInit).body as string)
    expect(body1).toMatchObject({ baseUrl, apiKey: 'sk-key-de-prueba', label })
    expect(posts()).toEqual([
      ['/api/keys/custom', expect.objectContaining({ method: 'POST' })],
      ['/api/health/check/42', { method: 'POST' }],
    ])
    expect(container.querySelector('[role="dialog"]')).toBeNull()

    await act(async () => { terminarCheck() })
    await flush()
    const dialog = container.querySelector('[role="dialog"]')
    if (status === 'invalid') {
      expect(dialog).toBeNull()
      expect(fila.querySelector('[role="alert"]')?.textContent).toContain('La key no es válida')
    } else {
      expect(dialog?.getAttribute('data-key-id')).toBe('42')
    }
    expect(container.contains(form)).toBe(false)
  })

  it('si falla el POST muestra la ayuda y el detalle recortado y permite corregir la key', async () => {
    const mensaje = `403 Forbidden: ${'x'.repeat(180)}`
    vi.mocked(apiFetch).mockImplementation(async path => {
      if (path === '/api/keys/custom') throw new Error(mensaje)
      return []
    })

    const { fila, form, key, guardar } = await abrirFormulario('Claude (Anthropic)')
    await escribirKey(key, 'sk-key-de-prueba')
    await act(async () => { guardar.click() })
    await flush()

    const error = form.querySelector('[role="alert"]')
    expect(error?.textContent).toContain('El proveedor bloquea tu conexión')
    expect(error?.querySelector('.font-mono')?.textContent).toBe(`Detalle: ${mensaje.slice(0, 180)}`)
    expect(posts().map(([path]) => path)).toEqual(['/api/keys/custom'])
    expect(fila.contains(form)).toBe(true)

    await escribirKey(key, 'sk-otra-key-de-prueba')
    expect(form.querySelector('[role="alert"]')).toBeNull()
  })

  it('Groq sigue guardando y verificando con el flujo normal', async () => {
    vi.mocked(apiFetch).mockImplementation(async (path, options) => {
      if (path === '/api/keys' && options?.method === 'POST') return { id: 43 }
      if (path === '/api/health/check/43') return { keyId: 43, status: 'healthy' }
      return []
    })

    const { form, key, guardar } = await abrirFormulario('Groq', false)
    expect(form.textContent).not.toContain(aviso)
    await escribirKey(key, 'gsk_key_de_prueba')
    await act(async () => { guardar.click() })
    await flush()

    const call0 = posts()[0]
    expect(call0[0]).toBe('/api/keys')
    expect((call0[1] as RequestInit).method).toBe('POST')
    const body1 = JSON.parse((call0[1] as RequestInit).body as string)
    expect(body1).toMatchObject({ platform: 'groq', key: 'gsk_key_de_prueba' })
    expect(posts()).toEqual([
      ['/api/keys', expect.objectContaining({ method: 'POST' })],
      ['/api/health/check/43', { method: 'POST' }],
    ])
    expect(container.querySelector('[role="dialog"]')).toBeNull()
  })
})
