// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import { ModelosPagados } from './modelos-pagados'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn() } }))
vi.mock('@/components/keys/discover-models-dialog', () => ({
  DiscoverModelsDialog: ({ open, endpoint, onRegistered, onOpenChange }: {
    open: boolean
    endpoint: { keyId: number }
    onRegistered: () => void
    onOpenChange: (open: boolean) => void
  }) => open && (
    <div role="dialog" data-key-id={endpoint.keyId}>
      <button type="button" onClick={onRegistered}>Registrar</button>
      <button type="button" onClick={() => onOpenChange(false)}>Cerrar</button>
    </div>
  ),
}))

const modelo = {
  id: 1,
  platform: 'custom',
  endpointScope: 'https://api.openai.com:8443/otro-path',
  modelId: 'gpt-4.1',
  displayName: 'GPT-4.1',
  enabled: true,
}
const aviso = 'Sin modelos activos: el router no usará esta key. Elige al menos uno.'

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

async function mount(abrirAlCargar?: boolean) {
  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <ModelosPagados baseUrl="https://api.openai.com/v1" keyId={42} nombre="ChatGPT" abrirAlCargar={abrirAlCargar} />
      </QueryClientProvider>,
    )
  })
  await flush()
}

describe('ModelosPagados', () => {
  it('muestra solo los modelos custom del mismo host con etiquetas y estado', async () => {
    vi.mocked(apiFetch).mockResolvedValue([
      modelo,
      { ...modelo, id: 2, displayName: null, modelId: 'gpt-4.1-mini', enabled: false },
      { ...modelo, id: 3, displayName: 'Modelo local', endpointScope: 'http://127.0.0.1/v1' },
      { ...modelo, id: 4, displayName: 'Otro proveedor', endpointScope: 'https://api.anthropic.com/v1' },
      { ...modelo, id: 5, displayName: 'Prefijo engañoso', endpointScope: 'https://api.openai.com.evil.test/v1' },
      { ...modelo, id: 6, displayName: 'Modelo de catálogo', platform: 'openai' },
      { ...modelo, id: 7, displayName: 'URL inválida', endpointScope: 'no-es-url' },
      { ...modelo, id: 8, displayName: 'Sin endpoint', endpointScope: null },
    ])
    await mount()

    expect(apiFetch).toHaveBeenCalledWith('/api/models')
    const checkboxes = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
    expect(checkboxes.map(input => input.labels?.[0]?.textContent)).toEqual(['GPT-4.1', 'gpt-4.1-mini'])
    expect(checkboxes.map(input => input.checked)).toEqual([true, false])
    expect(container.textContent).not.toContain(aviso)
  })

  it('desmarca el modelo con PATCH y vuelve a consultar su estado', async () => {
    vi.mocked(apiFetch)
      .mockResolvedValueOnce([modelo])
      .mockResolvedValueOnce({})
      .mockResolvedValue([{ ...modelo, enabled: false }])
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    await mount()

    const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    await act(async () => { checkbox.click() })
    await flush()

    expect(apiFetch).toHaveBeenCalledWith('/api/models/1', {
      method: 'PATCH',
      body: JSON.stringify({ enabled: false }),
    })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['models'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['fallback'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['keys'] })
    expect(checkbox.checked).toBe(false)
    expect(container.textContent).toContain(aviso)
  })

  it('muestra el aviso ámbar cuando no hay modelos activos', async () => {
    vi.mocked(apiFetch).mockResolvedValue([])
    await mount()

    const status = container.querySelector('[role="status"]')!
    expect(status.textContent).toContain(aviso)
    expect(status.classList.contains('border-amber-500/40')).toBe(true)
    expect(status.classList.contains('bg-amber-500/5')).toBe(true)
  })

  it('abre el diálogo con la key activa y actualiza los datos al registrar', async () => {
    vi.mocked(apiFetch).mockResolvedValue([])
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    await mount()

    expect(container.querySelector('[role="dialog"]')).toBeNull()
    const elegir = [...container.querySelectorAll('button')].find(button => button.textContent === 'Elegir modelos')!
    await act(async () => { elegir.click() })

    const dialog = container.querySelector('[role="dialog"]')!
    expect(dialog.getAttribute('data-key-id')).toBe('42')
    await act(async () => { dialog.querySelector('button')!.click() })
    await flush()
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['models'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['fallback'] })
  })

  it('arranca con el diálogo abierto si se solicita y vuelve a la lista al cerrarlo', async () => {
    vi.mocked(apiFetch).mockResolvedValue([modelo])
    await mount(true)

    const dialog = container.querySelector('[role="dialog"]')!
    expect(dialog.getAttribute('data-key-id')).toBe('42')
    const cerrar = [...dialog.querySelectorAll('button')].find(button => button.textContent === 'Cerrar')!
    await act(async () => { cerrar.click() })

    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(container.textContent).toContain('Elegir modelos')
    expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(true)
  })

  it('informa del error de carga y permite abrir el selector', async () => {
    vi.mocked(apiFetch).mockRejectedValue(new Error('Error al consultar modelos'))
    await mount()

    expect(container.textContent).toContain('No se pudieron cargar los modelos.')
    expect(container.textContent).not.toContain(aviso)
    expect(container.querySelector('button')?.disabled).toBe(false)
  })

  it('muestra el error del PATCH y conserva el estado anterior', async () => {
    vi.mocked(apiFetch).mockResolvedValueOnce([modelo]).mockRejectedValueOnce(new Error('Error al guardar'))
    await mount()

    const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    await act(async () => { checkbox.click() })
    await flush()

    expect(toast.error).toHaveBeenCalledWith('Error al guardar')
    expect(checkbox.checked).toBe(true)
    expect(checkbox.disabled).toBe(false)
  })
})
