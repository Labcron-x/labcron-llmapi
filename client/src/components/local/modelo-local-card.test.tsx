// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import ModeloLocalCard, { type EstadoStrata } from './modelo-local-card'
import type { InfoPaquete } from '@/pages/LocalModelsPage'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn() } }))

const mocked = vi.mocked(apiFetch)
const mockedToast = vi.mocked(toast)

const paquetes: InfoPaquete[] = [
  { id: 'balanced', nombre: 'Balanced', tamanoMb: 20480, descargaMb: 24576, vramIdealGb: 24, recomendado: true, encaja: 'si' },
  { id: 'ultra', nombre: 'Ultra', tamanoMb: 32768, descargaMb: 40960, vramIdealGb: 32, recomendado: false, encaja: 'justo' },
]

const modelos = [
  { id: 'qwen4-35b-a3b', nombre: 'Qwen4-35B-A3B', descripcion: 'el de siempre' },
  { id: 'ornith', nombre: 'Ornith-1.5-35B-A3B', descripcion: 'misma base' },
]

function strata(overrides: Partial<EstadoStrata> = {}): EstadoStrata {
  return {
    soportado: true,
    instalado: true,
    version: 'b1',
    tarea: null,
    servidor: { estado: 'apagado', puerto: 3011, error: null },
    modelo: { id: null, familia: 'qwen4-35b-a3b', paquete: 'balanced', descargado: true },
    modelos,
    paquetes,
    listos: [
      { modelo: 'ornith', nombre: 'Ornith-1.5-35B-A3B', paquete: 'Q4_K_M', encaja: 'si' },
    ],
    ajustes: { enRouter: true, puerto: 3011, modelo: 'qwen4-35b-a3b', paquete: 'balanced', razonamiento: 'low' },
    hardware: { ramGb: 32, vramGb: 24, recomendado: 'balanced' },
    conflictoMotorLocal: false,
    almacenamiento: { carpeta: 'C:\\x', automatica: true, libresGb: 100, necesariosGb: 31.4, alcanza: true, opciones: [] },
    descarga: null,
    ...overrides,
  }
}

type EstadoLocal = {
  motor: { instalado: boolean }
  servidor: { estado: 'apagado' | 'arrancando' | 'encendido' | 'error'; error: string | null; puerto: number }
  ajustes: { autoArranque: boolean; contexto: number; enRouter: boolean }
  puedeGestionar: boolean
}

function estado(overrides: Partial<EstadoLocal> = {}): EstadoLocal {
  return {
    motor: { instalado: true },
    servidor: { estado: 'apagado', error: null, puerto: 8080 },
    ajustes: { autoArranque: false, contexto: 8192, enRouter: true },
    puedeGestionar: true,
    ...overrides,
  }
}

const chicos = [
  { id: 'qwen/qwen3.5-9b:Q4_K_M', estado: 'descargado', progreso: null, vision: false, error: null },
  { id: 'google/gemma-4-12b:Q4_K_M', estado: 'cargado', progreso: null, vision: false, error: null },
]

let root: Root
let container: HTMLDivElement
let client: QueryClient

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  mocked.mockReset()
  mockedToast.error.mockClear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

afterEach(() => {
  act(() => root.unmount())
  client.clear()
  container.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function flush() {
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0))
    })
  }
}

async function mount(
  data: { strata?: EstadoStrata; estado?: EstadoLocal; modelos?: unknown[] } = {},
  puedeGestionar = true,
) {
  mocked.mockImplementation(async (url, options) => {
    if (options?.method) return {}
    if (url === '/api/local/strata') return data.strata ?? strata()
    if (url === '/api/local/estado') return data.estado ?? estado()
    if (url === '/api/local/modelos') return { modelos: data.modelos ?? chicos }
    throw new Error(`Unexpected request: ${url}`)
  })
  act(() => root.render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="en">
          <MemoryRouter>
            <ModeloLocalCard puedeGestionar={puedeGestionar} />
          </MemoryRouter>
        </I18nProvider>
      </QueryClientProvider>
    </StrictMode>,
  ))
  await flush()
}

function button(text: string, dentro: ParentNode = container): HTMLButtonElement {
  const found = [...dentro.querySelectorAll('button')].find(el => el.textContent?.trim() === text)
  if (!found) throw new Error(`Button missing: ${text}`)
  return found
}

async function click(element: HTMLElement) {
  act(() => element.click())
  await flush()
}

it('says no model is on when both engines are off', async () => {
  await mount()
  expect(container.textContent).toContain('None running')
  expect(button('Change model')).toBeDefined()
})

it('shows the Strata status line and reasoning while Strata is on', async () => {
  await mount({
    strata: strata({
      servidor: { estado: 'encendido', puerto: 3011, error: null },
      modelo: { id: 'qwen/qwen4-35b-a3b:balanced.gguf', familia: 'qwen4-35b-a3b', paquete: 'balanced', descargado: true },
    }),
  })
  expect(container.textContent).toContain('Strata · Qwen4-35B-A3B Balanced')
  expect(container.querySelector('select')).not.toBeNull()
  expect(button('Stop')).toBeDefined()
})

it('shows how many small models are on when llama.cpp is running', async () => {
  await mount({ estado: estado({ servidor: { estado: 'encendido', error: null, puerto: 8080 } }) })
  expect(container.textContent).toContain('Local Models · 2 models')
  expect(button('Stop')).toBeDefined()
})

it('opens the change-model dialog and starts a ready Strata model', async () => {
  mocked.mockClear()
  await mount()
  await click(button('Change model'))
  expect(document.body.textContent).toContain('Ornith-1.5-35B-A3B')
  await click(button('Start', document.body))
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/ajustes', {
    method: 'PUT',
    body: JSON.stringify({ modelo: 'ornith', paquete: 'Q4_K_M' }),
  })
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/encender', { method: 'POST' })
})

it('starts the small models from the dialog', async () => {
  mocked.mockClear()
  await mount({ strata: strata({ listos: [] }) })
  await click(button('Change model'))
  expect(document.body.textContent).toContain('qwen/qwen3.5-9b:Q4_K_M')
  await click(button('Start', document.body))
  expect(mocked).toHaveBeenCalledWith('/api/local/servidor/encender', { method: 'POST' })
})

it('toggles use-in-router for the engine that is selected', async () => {
  mocked.mockClear()
  await mount()
  const on = container.querySelector('[role="switch"]') as HTMLElement
  await click(on)
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/ajustes', {
    method: 'PUT',
    body: JSON.stringify({ enRouter: false }),
  })

  mocked.mockClear()
  act(() => root.unmount())
  root = createRoot(container)
  await mount({ estado: estado({ servidor: { estado: 'encendido', error: null, puerto: 8080 } }) })
  await click(container.querySelector('[role="switch"]') as HTMLElement)
  expect(mocked).toHaveBeenCalledWith('/api/local/ajustes', {
    method: 'PUT',
    body: JSON.stringify({ enRouter: false }),
  })
})

it('stops the running Strata engine', async () => {
  mocked.mockClear()
  await mount({ strata: strata({ servidor: { estado: 'encendido', puerto: 3011, error: null } }) })
  await click(button('Stop'))
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/apagar', { method: 'POST' })
})

it('disables the actions when the dashboard cannot manage the PC', async () => {
  await mount({}, false)
  expect(button('Change model').disabled).toBe(true)
  expect((container.querySelector('[role="switch"]') as HTMLElement).matches(':disabled, [aria-disabled="true"]')).toBe(true)
})

it('shows the empty notices when nothing is ready yet', async () => {
  await mount({
    strata: strata({ instalado: false, listos: [] }),
    estado: estado({ motor: { instalado: false } }),
  })
  await click(button('Change model'))
  expect(document.body.textContent).toContain('You haven’t downloaded any Strata models yet')
  expect(document.body.textContent).toContain('You haven’t installed any small models yet')
})

it('shows the download progress while Strata is starting', async () => {
  await mount({
    strata: strata({
      servidor: { estado: 'arrancando', puerto: 3011, error: null },
      descarga: { descargadosGb: 3.1, totalGb: 23.4 },
    }),
  })
  expect(container.textContent).toContain('Downloading 3.1 of 23.4 GB')
  const bar = container.querySelector<HTMLProgressElement>('progress')!
  expect(bar.value).toBe(3.1)
  expect(bar.max).toBe(23.4)
})
