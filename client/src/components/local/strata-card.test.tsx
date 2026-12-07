// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import StrataCard from './strata-card'
import type { EstadoStrata, InfoPaquete } from '@/pages/LocalModelsPage'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn() } }))

const mocked = vi.mocked(apiFetch)
const mockedToast = vi.mocked(toast)

const paquetes: InfoPaquete[] = [
  { id: 'compact', nombre: 'Compact', tamanoMb: 10240, descargaMb: 12288, vramIdealGb: 12, recomendado: false, encaja: 'si' },
  { id: 'balanced', nombre: 'Balanced', tamanoMb: 20480, descargaMb: 24576, vramIdealGb: 24, recomendado: true, encaja: 'si' },
  { id: 'ultra', nombre: 'Ultra', tamanoMb: 32768, descargaMb: 40960, vramIdealGb: 32, recomendado: false, encaja: 'no' },
]

function strata(overrides: Partial<EstadoStrata> = {}): EstadoStrata {
  return {
    soportado: true,
    instalado: true,
    version: 'b1',
    tarea: null,
    servidor: { estado: 'apagado', puerto: 3011, error: null },
    modelo: { id: 'qwen/qwen4-35b-a3b:balanced.gguf', paquete: 'balanced' },
    paquetes,
    ajustes: { autoArranque: false, puerto: 3011, paquete: 'balanced' },
    hardware: { ramGb: 16, vramGb: 8, recomendado: 'balanced' },
    conflictoMotorLocal: false,
    ...overrides,
  }
}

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

async function mount(data: EstadoStrata, puedeGestionar = true) {
  mocked.mockImplementation(async (url, options) => {
    if (options?.method) return {}
    if (url === '/api/local/strata') return data
    throw new Error(`Unexpected request: ${url}`)
  })
  act(() => root.render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="en">
          <StrataCard puedeGestionar={puedeGestionar} />
        </I18nProvider>
      </QueryClientProvider>
    </StrictMode>,
  ))
  await flush()
}

function button(text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll('button')].find(el => el.textContent?.trim() === text)
  if (!found) throw new Error(`Button missing: ${text}`)
  return found
}

function radio(name: string): HTMLButtonElement {
  const found = [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(el => el.textContent?.includes(name))
  if (!found) throw new Error(`Radio missing: ${name}`)
  return found
}

async function click(element: HTMLElement) {
  act(() => element.click())
  await flush()
}

it('shows only the unsupported notice when not supported', async () => {
  await mount(strata({ soportado: false }))
  expect(container.textContent).toContain('Windows only for now')
  expect(container.querySelector('[role="radio"]')).toBeNull()
})

it('shows the three packages and marks only the recommended one', async () => {
  await mount(strata())
  for (const name of ['Compact', 'Balanced', 'Ultra']) expect(container.textContent).toContain(name)
  const badges = [...container.querySelectorAll('[data-slot="badge"]')]
  expect(badges.filter(badge => badge.textContent?.trim() === 'Recommended for your PC')).toHaveLength(1)
  expect(radio('Balanced').classList.contains('border-primary')).toBe(true)
  expect(radio('Balanced').getAttribute('aria-checked')).toBe('true')
})

it('shows the 35B, MoE description and size in GB', async () => {
  await mount(strata())
  expect(container.textContent).toContain('An optimized engine to run Qwen4-35B-A3B')
  expect(container.textContent).toContain('20.0 GB')
})

it('shows the install button when not installed and calls the POST', async () => {
  mocked.mockClear()
  await mount(strata({ instalado: false, version: null, modelo: { id: null, paquete: 'balanced' } }))
  await click(button('Install Strata'))
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/instalar', { method: 'POST' })
})

it('shows the installing state while an install task is running', async () => {
  await mount(strata({ instalado: false, tarea: { tipo: 'instalar', registro: ['fetching…'] } }))
  expect(button('Installing…').disabled).toBe(true)
})

it('offers download-and-start when the model was never downloaded', async () => {
  await mount(strata({ modelo: { id: null, paquete: 'balanced' } }))
  expect(button('Download and start')).toBeDefined()
  expect(container.textContent).toContain('The first time it downloads about 24.0 GB and can take a while; after that it just starts.')
})

it('shows the start button when the model is already downloaded', async () => {
  await mount(strata())
  expect(button('Start')).toBeDefined()
})

it('shows the preparing indicator while starting', async () => {
  await mount(strata({
    servidor: { estado: 'arrancando', puerto: 3011, error: null },
    tarea: { tipo: 'encender', registro: ['loading…'] },
  }))
  expect(container.textContent).toContain('Preparing the model…')
})

it('shows the running badge, copy button and stop when on', async () => {
  await mount(strata({ servidor: { estado: 'encendido', puerto: 3011, error: null } }))
  const badges = [...container.querySelectorAll('[data-slot="badge"]')]
  expect(badges.some(badge => badge.textContent?.trim() === 'On')).toBe(true)
  expect(container.textContent).toContain('qwen/qwen4-35b-a3b:balanced.gguf')
  expect(button('Copy model id')).toBeDefined()
  expect(button('Stop')).toBeDefined()
})

it('shows the error message and retry on a server error', async () => {
  mocked.mockClear()
  await mount(strata({ servidor: { estado: 'error', puerto: 3011, error: 'boom' } }))
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('boom')
  await click(button('Retry'))
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/encender', { method: 'POST' })
})

it('asks for confirmation before starting when there is a local-engine conflict', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  mocked.mockClear()
  await mount(strata({ conflictoMotorLocal: true }))
  await click(button('Start'))
  expect(confirm).toHaveBeenCalledWith('The local engine (llama.cpp) will be turned off because the card can’t fit both')
  expect(mocked).not.toHaveBeenCalledWith('/api/local/strata/encender', { method: 'POST' })
  confirm.mockReturnValue(true)
  await click(button('Start'))
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/encender', { method: 'POST' })
})

it('sends PUT with the package when a package is chosen', async () => {
  mocked.mockClear()
  await mount(strata())
  await click(radio('Ultra'))
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/ajustes', {
    method: 'PUT',
    body: JSON.stringify({ paquete: 'ultra' }),
  })
})

it('shows the no-fit warning when the selected package does not fit', async () => {
  await mount(strata({ ajustes: { autoArranque: false, puerto: 3011, paquete: 'ultra' } }))
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    'Your PC doesn’t have enough memory; it will work reading from disk and be very slow',
  )
})

it('locks the package selector while Strata is starting or on', async () => {
  await mount(strata({ servidor: { estado: 'encendido', puerto: 3011, error: null } }))
  expect(container.textContent).toContain('Turn off Strata to change the package')
  for (const name of ['Compact', 'Balanced', 'Ultra']) expect(radio(name).disabled).toBe(true)
})

it('sends PUT for the auto-start switch', async () => {
  mocked.mockClear()
  await mount(strata())
  const switchEl = container.querySelector('[role="switch"]') as HTMLElement
  await click(switchEl)
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/ajustes', {
    method: 'PUT',
    body: JSON.stringify({ autoArranque: true }),
  })
})

it('disables the actions when the dashboard cannot manage the PC', async () => {
  await mount(strata(), false)
  expect(button('Start').disabled).toBe(true)
  for (const name of ['Compact', 'Balanced', 'Ultra']) expect(radio(name).disabled).toBe(true)
  expect((container.querySelector('[role="switch"]') as HTMLElement).matches(':disabled, [aria-disabled="true"]')).toBe(true)
})

it('collapses the task log under “View details”', async () => {
  await mount(strata({
    servidor: { estado: 'apagado', puerto: 3011, error: null },
    tarea: { tipo: 'encender', registro: ['line one', 'line two'] },
  }))
  expect(container.querySelector('summary')?.textContent).toBe('View details')
  expect(container.querySelector('pre')?.textContent).toContain('line one')
})