// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import StrataCard, { type ActualizacionesStrata, type EstadoStrata } from './strata-card'
import type { InfoPaquete } from '@/pages/LocalModelsPage'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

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
    modelo: { id: null, paquete: 'balanced', descargado: true },
    paquetes,
    ajustes: { enRouter: false, puerto: 3011, paquete: 'balanced', razonamiento: 'low' },
    hardware: { ramGb: 16, vramGb: 8, recomendado: 'balanced' },
    conflictoMotorLocal: false,
    almacenamiento: {
      carpeta: 'C:UsersmeAppDataLocalStrataStrata-data',
      automatica: true,
      libresGb: 100,
      necesariosGb: 31.4,
      alcanza: true,
      opciones: [
        { carpeta: 'C:UsersmeAppDataLocalStrataStrata-data', libresGb: 100, alcanza: true },
        { carpeta: 'D:Strata-data', libresGb: 117, alcanza: true },
        { carpeta: 'E:Strata-data', libresGb: 12, alcanza: false },
      ],
    },
    descarga: null,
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
  mockedToast.success.mockClear()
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

async function mount(data: EstadoStrata, puedeGestionar = true, compacto = false) {
  mocked.mockImplementation(async (url, options) => {
    if (options?.method) return {}
    if (url === '/api/local/strata') return data
    throw new Error(`Unexpected request: ${url}`)
  })
  act(() => root.render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="en">
          <StrataCard puedeGestionar={puedeGestionar} compacto={compacto} />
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
  expect(radio('Balanced').parentElement!.classList.contains('border-primary')).toBe(true)
  expect(radio('Balanced').getAttribute('aria-checked')).toBe('true')
})

it('shows the 35B, MoE description and size in GB', async () => {
  await mount(strata())
  expect(container.textContent).toContain('Engine tuned to run large MoE models (Qwen4-35B-A3B')
  expect(container.textContent).toContain('20.0 GB')
})

it('shows the install button when not installed and calls the POST', async () => {
  mocked.mockClear()
  await mount(strata({ instalado: false, version: null, modelo: { id: null, paquete: 'balanced', descargado: false } }))
  await click(button('Install Strata'))
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/instalar', { method: 'POST' })
})

it('shows the installing state while an install task is running', async () => {
  await mount(strata({ instalado: false, tarea: { tipo: 'instalar', registro: ['fetching…'] } }))
  expect(button('Installing…').disabled).toBe(true)
})

it('keeps the panel actions hidden until the install task finishes', async () => {
  await mount(strata({ tarea: { tipo: 'instalar', registro: [] } }))
  expect(container.textContent).not.toContain('Open Strata')
  expect(container.textContent).not.toContain('Copy API key')
})

it('offers download-and-start when the model was never downloaded', async () => {
  await mount(strata({ modelo: { id: null, paquete: 'balanced', descargado: false } }))
  expect(button('Download and start')).toBeDefined()
  expect([...container.querySelectorAll('button')].some(el => el.textContent?.trim() === 'Start')).toBe(false)
  expect(container.textContent).toContain('The first time it downloads about 24.6 GB and can take a while; after that it just starts.')
})

it('shows the start button when the model is already downloaded', async () => {
  await mount(strata())
  expect(button('Start')).toBeDefined()
  expect(container.textContent).not.toContain('Download and start')
  expect(container.textContent).not.toContain('The first time it downloads')
})

it.each([false, true])('shows the panel actions while off (compact: %s)', async (compacto) => {
  await mount(strata(), true, compacto)
  expect(button('Open Strata').disabled).toBe(true)
  expect(button('Open Strata').title).toBe('Turn Strata on to open its panel')
  expect(container.querySelector('a[href^="http://127.0.0.1:"]')).toBeNull()
  expect(button('Copy API key').disabled).toBe(false)
})

it.each([false, true])('links to the running Strata panel (compact: %s)', async (compacto) => {
  await mount(strata({ servidor: { estado: 'encendido', puerto: 3019, error: null } }), true, compacto)
  const link = container.querySelector('a[href="http://127.0.0.1:3019/"]')
  expect(link?.textContent?.trim()).toBe('Open Strata')
  expect(link?.getAttribute('target')).toBe('_blank')
  expect(link?.getAttribute('rel')).toBe('noopener noreferrer')
  expect(button('Copy API key').disabled).toBe(false)
})

it('copies the API key and confirms with a toast', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  await mount(strata())
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  mocked.mockResolvedValueOnce({ clave: 'clave-de-prueba' })
  await click(button('Copy API key'))
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/clave')
  expect(writeText).toHaveBeenCalledWith('clave-de-prueba')
  expect(mockedToast.success).toHaveBeenCalledWith('API key copied. Paste it in the API key field of the Strata panel if it asks for one.')
})

it.each(['request', 'clipboard'])('shows a copy error when the %s fails', async (failure) => {
  const writeText = vi.fn().mockRejectedValue(new Error('Clipboard failure'))
  await mount(strata())
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  if (failure === 'request') mocked.mockRejectedValueOnce(new Error('Request failure'))
  else mocked.mockResolvedValueOnce({ clave: 'clave-de-prueba' })
  await click(button('Copy API key'))
  expect(mockedToast.error).toHaveBeenCalledWith("Couldn't copy the API key")
  expect(mockedToast.success).not.toHaveBeenCalled()
})

it.each([
  { descargado: true, text: 'Loading the model into memory… this can take a few minutes.' },
  { descargado: false, text: 'Preparing the model… (the first time it downloads and may take several minutes)' },
])('shows an indeterminate startup indicator when downloaded is $descargado', async ({ descargado, text }) => {
  await mount(strata({
    servidor: { estado: 'arrancando', puerto: 3011, error: null },
    tarea: { tipo: 'encender', registro: ['loading…'] },
    modelo: { id: null, paquete: 'balanced', descargado },
  }))
  expect(container.textContent).toContain(text)
  const bar = container.querySelector('div[role="progressbar"]')
  expect(bar?.getAttribute('aria-label')).toBe(text)
  expect(bar?.getAttribute('aria-valuetext')).toBe(text)
  expect(bar?.hasAttribute('aria-valuenow')).toBe(false)
})

it('says it is loading, not preparing, when the files are complete but it never started before', async () => {
  await mount(strata({
    servidor: { estado: 'arrancando', puerto: 3011, error: null },
    tarea: { tipo: 'encender', registro: [] },
    modelo: { id: null, paquete: 'balanced', descargado: false },
    descarga: { descargadosGb: 19.4, totalGb: 19.4 },
  }))
  expect(container.textContent).toContain('Loading the model into memory')
  expect(container.textContent).not.toContain('Preparing the model')
})

it('marks the downloaded sizes and uninstalls one from its row after confirming', async () => {
  const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true)
  await mount(strata({ instalados: [
    { modelo: 'qwen4-35b-a3b', nombre: 'Qwen4-35B-A3B', tamano: 'Qwen4-35B-A3B-Balanced', gb: 23.9 },
    { modelo: 'inkling-2-mini', nombre: 'Inkling-2-Mini', tamano: 'Inkling-2-Mini-SQv2-20', gb: 19.4 },
  ] }))
  expect(container.textContent).not.toContain('Inkling-2-Mini SQv2-20')
  const botones = [...container.querySelectorAll('button')].filter(b => b.textContent === 'Uninstall')
  expect(botones).toHaveLength(1)
  expect(botones[0].getAttribute('aria-label')).toBe('Uninstall Balanced')
  act(() => botones[0].click())
  await flush()
  expect(confirmar).toHaveBeenCalledWith(expect.stringContaining('Uninstall Balanced?'))
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/modelos/qwen4-35b-a3b?tamano=Qwen4-35B-A3B-Balanced', { method: 'DELETE' })
  confirmar.mockRestore()
})

it('locks uninstall while Strata is on and hides it in the compact card', async () => {
  const instalados = [{ modelo: 'qwen4-35b-a3b', nombre: 'Qwen4-35B-A3B', tamano: 'Qwen4-35B-A3B-Balanced', gb: 23.9 }]
  await mount(strata({ instalados, servidor: { estado: 'encendido', puerto: 3011, error: null } }))
  expect(button('Uninstall').disabled).toBe(true)
  act(() => root.unmount())
  root = createRoot(container)
  await mount(strata({ instalados }), true, true)
  expect(container.textContent).not.toContain('Uninstall')
})

it('shows the running badge, copy button and stop when on', async () => {
  await mount(strata({
    servidor: { estado: 'encendido', puerto: 3011, error: null },
    modelo: { id: 'qwen/qwen4-35b-a3b:balanced.gguf', paquete: 'balanced', descargado: true },
  }))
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
  await click(radio('Compact'))
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/ajustes', {
    method: 'PUT',
    body: JSON.stringify({ paquete: 'compact' }),
  })
  expect(radio('Ultra').disabled).toBe(true)
})

it('shows the no-fit warning when the selected package does not fit', async () => {
  await mount(strata({ ajustes: { ...strata().ajustes, paquete: 'ultra' } }))
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    'Your PC doesn’t have enough memory; it will work reading from disk and be very slow',
  )
})

it('locks the package selector while Strata is starting or on', async () => {
  await mount(strata({ servidor: { estado: 'encendido', puerto: 3011, error: null } }))
  expect(container.textContent).toContain('Turn off Strata to change the package')
  for (const name of ['Compact', 'Balanced', 'Ultra']) expect(radio(name).disabled).toBe(true)
})

it('sends PUT for the use-in-router switch', async () => {
  mocked.mockClear()
  await mount(strata())
  const switchEl = container.querySelector('[role="switch"]') as HTMLElement
  await click(switchEl)
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/ajustes', {
    method: 'PUT',
    body: JSON.stringify({ enRouter: true }),
  })
})

it('disables the actions when the dashboard cannot manage the PC', async () => {
  await mount(strata(), false)
  expect(button('Start').disabled).toBe(true)
  expect(container.textContent).not.toContain('Open Strata')
  expect(container.textContent).not.toContain('Copy API key')
  for (const name of ['Compact', 'Balanced', 'Ultra']) expect(radio(name).disabled).toBe(true)
  expect((container.querySelector('[role="switch"]') as HTMLElement).matches(':disabled, [aria-disabled="true"]')).toBe(true)
  expect(container.querySelector<HTMLSelectElement>('select[aria-describedby="strata-reasoning-hint"]')!.disabled).toBe(true)
})

it('hides the running panel actions when the dashboard cannot manage the PC', async () => {
  await mount(strata({ servidor: { estado: 'encendido', puerto: 3011, error: null } }), false)
  expect(container.textContent).not.toContain('Open Strata')
  expect(container.textContent).not.toContain('Copy API key')
})

it('collapses the task log under “View details”', async () => {
  await mount(strata({
    servidor: { estado: 'apagado', puerto: 3011, error: null },
    tarea: { tipo: 'encender', registro: ['line one', 'line two'] },
  }))
  expect(container.querySelector('summary')?.textContent).toBe('View details')
  expect(container.querySelector('pre')?.textContent).toContain('line one')
})

function choose(select: HTMLSelectElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, value)
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

it('shows the labeled default reasoning selector and saves changes while Strata is on', async () => {
  const data = strata({ servidor: { estado: 'encendido', puerto: 3011, error: null } })
  await mount(data)
  const select = container.querySelector<HTMLSelectElement>('select[aria-describedby="strata-reasoning-hint"]')!
  expect(select.labels?.[0]?.querySelector('span')?.textContent).toBe('Default reasoning')
  expect(container.querySelector('#strata-reasoning-hint')?.textContent).toBe(
    'Used when the app does not specify a level. More reasoning means more considered responses, but they take much longer.',
  )
  expect(select.value).toBe('low')
  expect([...select.options].map(option => [option.value, option.textContent])).toEqual([
    ['off', 'Off'], ['low', 'Low (recommended)'], ['medium', 'Medium'], ['high', 'High'],
  ])

  const updated = strata({ ...data, ajustes: { ...data.ajustes, razonamiento: 'high' } })
  mocked.mockResolvedValueOnce(updated).mockResolvedValueOnce(updated)
  choose(select, 'high')
  await flush()
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/ajustes', {
    method: 'PUT', body: JSON.stringify({ razonamiento: 'high' }),
  })
  expect(select.value).toBe('high')
})

it('lets the user pick the drive for the model and go back to automatic', async () => {
  mocked.mockClear()
  await mount(strata({ modelo: { id: null, paquete: 'balanced', descargado: false } }))
  const select = container.querySelector<HTMLSelectElement>('select[aria-label="Where the model is saved"]')!
  expect(select.value).toBe('')
  expect([...select.options].map(o => o.textContent)).toEqual([
    'Automatic (recommended)',
    'C:UsersmeAppDataLocalStrataStrata-data · 100.0 GB free',
    'D:Strata-data · 117.0 GB free',
    'E:Strata-data · 12.0 GB free · not enough space',
  ])
  expect(container.textContent).toContain('Needs 31.4 GB; 100.0 GB free on C:UsersmeAppDataLocalStrataStrata-data.')
  choose(select, 'D:Strata-data')
  await flush()
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/ajustes', { method: 'PUT', body: JSON.stringify({ carpeta: 'D:Strata-data' }) })
  choose(select, '')
  await flush()
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/ajustes', { method: 'PUT', body: JSON.stringify({ carpeta: null }) })
})

it('warns and blocks the download when no drive has room', async () => {
  await mount(strata({
    modelo: { id: null, paquete: 'balanced', descargado: false },
    almacenamiento: { carpeta: 'D:Strata-data', automatica: true, libresGb: 20, necesariosGb: 31.4, alcanza: false, opciones: [{ carpeta: 'D:Strata-data', libresGb: 20, alcanza: false }] },
  }))
  expect(container.textContent).toContain('Not enough space on D:Strata-data. Pick another drive or free up 11.4 GB.')
  expect(button('Download and start').disabled).toBe(true)
})

it('shows download progress with a cancel button while starting', async () => {
  mocked.mockClear()
  await mount(strata({
    servidor: { estado: 'arrancando', puerto: 3011, error: null },
    tarea: { tipo: 'encender', registro: [] },
    descarga: { descargadosGb: 3.1, totalGb: 23.4 },
  }))
  expect(container.textContent).toContain('Downloading 3.1 of 23.4 GB · 13%')
  const bar = container.querySelector<HTMLProgressElement>('progress[aria-label="Downloading 3.1 of 23.4 GB · 13%"]')!
  expect(bar.value).toBe(3.1)
  expect(bar.max).toBe(23.4)
  expect(container.querySelector<HTMLSelectElement>('select[aria-label="Where the model is saved"]')!.disabled).toBe(true)
  await click(button('Cancel'))
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/apagar', { method: 'POST' })
})

it('compact: picks a package from the select, only the ones that fit, and hides the storage selector', async () => {
  mocked.mockClear()
  await mount(strata(), true, true)
  const select = container.querySelector('select[aria-label="Choose your package"]') as HTMLSelectElement
  expect([...select.options].map(o => o.disabled)).toEqual([false, false, true])
  expect(container.textContent).not.toContain('Where the model is saved')
  act(() => {
    select.value = 'compact'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await flush()
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/ajustes', { method: 'PUT', body: JSON.stringify({ paquete: 'compact' }) })
})

it('lets you pick another Strata model, shows its sizes with the RAM they need, and links to the small models', async () => {
  mocked.mockClear()
  const modelos = [
    { id: 'qwen4-35b-a3b', nombre: 'Qwen4-35B-A3B', descripcion: 'el de siempre' },
    { id: 'ornith', nombre: 'Ornith-1.5-35B-A3B', descripcion: 'misma base que Qwen3.6' },
  ]
  const ornith: InfoPaquete[] = [
    { id: 'Q4_K_M', nombre: 'Q4_K_M', tamanoMb: 22231, descargaMb: 21710, vramIdealGb: 24, memoriaGb: 21.7, memoriaTotal: false, recomendado: true, encaja: 'si' },
  ]
  await mount(strata({ modelos, paquetes: ornith, modelo: { id: null, familia: 'ornith', paquete: 'Q4_K_M', descargado: false }, ajustes: { ...strata().ajustes, modelo: 'ornith', paquete: 'Q4_K_M' } }))
  expect(container.querySelector('[role="heading"]')?.textContent).toBe('Motor Local Strata · Ornith-1.5-35B-A3B')
  expect(container.textContent).toContain('misma base que Qwen3.6')
  expect(radio('Q4_K_M').parentElement!.textContent).toContain('Needs 21.7 GB of RAM')
  const link = [...container.querySelectorAll('a')].find(a => a.textContent === 'They are in Local Models')
  expect(link?.getAttribute('href')).toBe('#recomendados')
  const select = container.querySelector('select[aria-label="Model"]') as HTMLSelectElement
  act(() => {
    select.value = 'qwen4-35b-a3b'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await flush()
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/ajustes', { method: 'PUT', body: JSON.stringify({ modelo: 'qwen4-35b-a3b' }) })
})

it('locks the model selector while Strata is on', async () => {
  const modelos = [
    { id: 'qwen4-35b-a3b', nombre: 'Qwen4-35B-A3B', descripcion: 'x' },
    { id: 'ornith', nombre: 'Ornith-1.5-35B-A3B', descripcion: 'y' },
  ]
  await mount(strata({ modelos, servidor: { estado: 'encendido', puerto: 3011, error: null } }))
  expect((container.querySelector('select[aria-label="Model"]') as HTMLSelectElement).disabled).toBe(true)
  expect(container.textContent).toContain('Turn Strata off to change the model')
})

it('compact: sends you to Local models when Strata is not installed or downloaded yet', async () => {
  await mount(strata({ modelo: { id: null, paquete: 'balanced', descargado: false } }), true, true)
  expect(container.textContent).toContain('Set up Strata')
  expect(container.textContent).not.toContain('Download and start')
})

const actualizaciones: ActualizacionesStrata = {
  revisado: '2026-12-08T18:15:42Z',
  hayActualizacion: true,
  descargaBytes: 63667055,
  componentes: [
    { id: 'control', nombre: 'Strata', instalado: '0.1.75.2', disponible: '0.1.78', estado: 'disponible', descargaBytes: 63667055 },
    { id: 'inkling2', nombre: 'Motor inkling2', instalado: '0.1.73', disponible: '0.1.73', estado: 'al-dia', descargaBytes: 0 },
    { id: 'q4_lite', nombre: 'Motor q4_lite', instalado: '0.1.77', disponible: '0.1.77', estado: 'al-dia', descargaBytes: 0 },
  ],
}

it('checks for updates, lists the components and applies the update', async () => {
  await mount(strata())
  mocked.mockResolvedValueOnce(actualizaciones)
  await click(button('Check for updates'))
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/actualizaciones')
  expect(container.textContent).toContain('Strata')
  expect(container.textContent).toContain('0.1.75.2 → 0.1.78')
  expect(container.textContent).toContain('Checked:')
  expect(container.textContent).toContain('Up to date')
  await click(button('Update (61 MB)'))
  expect(mocked).toHaveBeenCalledWith('/api/local/strata/actualizar', { method: 'POST' })
})

it('shows the update already found on load and hides the controls in the compact card', async () => {
  await mount(strata({ actualizaciones }))
  expect(container.textContent).toContain('Update (61 MB)')
  act(() => root.unmount())
  root = createRoot(container)
  await mount(strata({ actualizaciones }), true, true)
  expect(container.textContent).not.toContain('Check for updates')
  expect(container.textContent).not.toContain('Update (61 MB)')
})
