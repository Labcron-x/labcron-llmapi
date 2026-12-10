// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import LocalModelsPage from './LocalModelsPage'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn() } }))

const mocked = vi.mocked(apiFetch)
const status = {
  plataforma: 'win32-x64',
  hardware: { ramTotalMb: 16384, ramLibreMb: 7000, cpuNucleos: 8, gpus: [] },
  motor: {
    instalado: true,
    version: 'b1234',
    backend: 'cuda-13.5',
    backendSugerido: 'cuda-13.5',
    backends: ['cpu', 'vulkan', 'cuda-12.4', 'cuda-13.5'],
  },
  servidor: { estado: 'encendido', puerto: 3011, error: null },
  ajustes: { autoArranque: true, contexto: 8192 },
  proveedor: { registrado: true, modelos: 1 },
  tarea: null,
  puedeGestionar: true,
}
const catalogBase = {
  familia: 'Example',
  descripcion: { en: 'English description', es: 'Descripción en español' },
  tamanoMb: 2048,
  contexto: 8192,
  vision: false,
  herramientas: false,
  licencia: 'MIT',
  progreso: null,
  error: null,
  paraTuPc: false,
}
const installedId = 'sample/models/model + small.gguf'
const catalog = [
  { ...catalogBase, id: 'big', nombre: 'Big model', encaja: 'no', ramMinMb: 32768, estado: 'incompleto' },
  { ...catalogBase, id: 'small', nombre: 'Small model', encaja: 'si', ramMinMb: 4096, estado: 'no' },
  { ...catalogBase, id: installedId, nombre: 'Medium model', encaja: 'justo', ramMinMb: 8192, estado: 'descargado' },
]
const installed = [{ id: installedId, estado: 'cargado', progreso: null, vision: false, error: null }]
const repo = 'org/example-gguf'
const remoteId = `${repo}/model.gguf`
const noEngine = {
  motor: { ...status.motor, instalado: false, version: null, backend: null },
  servidor: { ...status.servidor, estado: 'apagado' },
}

let root: Root
let container: HTMLDivElement
let client: QueryClient

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  mocked.mockReset()
  vi.mocked(toast.error).mockClear()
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
  vi.useRealTimers()
})

function mockApi(statusChanges: Record<string, unknown> = {}, localModels = installed) {
  mocked.mockImplementation(async (url, options) => {
    if (options?.method) return {}
    if (url === '/api/local/estado') return { ...status, ...statusChanges }
    if (url === '/api/local/strata') return { soportado: false }
    if (url === '/api/local/catalogo') return { modelos: catalog }
    if (url === '/api/local/modelos') return { modelos: localModels }
    if (url === '/api/local/recomendados') return { fecha: null, modelos: [] }
    if (url === '/api/local/buscar?q=example%20gguf') return { resultados: [{ repo, descargas: 123, likes: 8 }] }
    if (url === '/api/local/buscar/archivos?repo=org%2Fexample-gguf') {
      return { opciones: [{ id: remoteId, quant: 'Q4_K_M', tamanoMb: 3072 }] }
    }
    throw new Error(`Unexpected request: ${url}`)
  })
}

async function flush() {
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(2)
      else await new Promise(resolve => setTimeout(resolve, 0))
    })
  }
}

async function mount() {
  act(() => root.render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="en">
          <LocalModelsPage />
        </I18nProvider>
      </QueryClientProvider>
    </StrictMode>,
  ))
  await flush()
}

function button(text: string, parent: ParentNode = container): HTMLButtonElement {
  const found = [...parent.querySelectorAll('button')].find(element => element.textContent?.trim() === text)
  if (!found) throw new Error(`Button missing: ${text}`)
  return found
}

function row(text: string): HTMLLIElement {
  const found = [...container.querySelectorAll('li')].find(element => element.textContent?.includes(text))
  if (!found) throw new Error(`Row missing: ${text}`)
  return found
}

async function click(element: HTMLElement) {
  act(() => element.click())
  await flush()
}

function enterSearch(text: string) {
  const input = container.querySelector<HTMLInputElement>('input[type="search"]')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

it('preselects the recommended backend and sends it when installing the engine', async () => {
  mockApi(noEngine)
  await mount()
  expect(container.querySelector('[aria-label="Backend"] [data-slot="select-value"]')?.textContent).toBe('cuda-13.5 (recommended)')
  expect(container.textContent).toContain('Not installed')
  await click(button('Install engine'))
  expect(mocked).toHaveBeenCalledWith('/api/local/motor/instalar', {
    method: 'POST', body: JSON.stringify({ backend: 'cuda-13.5' }),
  })
})

it('shows the installation phase and accessible progress', async () => {
  mockApi({ ...noEngine, tarea: { tipo: 'instalar-motor', fase: 'verificando', progreso: 64, error: null } })
  await mount()
  expect(container.textContent).toContain('Verifying…')
  expect(container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('64')
  expect(container.querySelector('[role="progressbar"]')?.parentElement?.textContent).toBe('64%')
  expect(button('Install engine').disabled).toBe(true)
})

it('sorts the catalogue by minimum RAM and shows all three fit labels', async () => {
  mockApi()
  await mount()
  expect([...container.querySelectorAll('li h3')].map(element => element.textContent)).toEqual([
    'Small model', 'Medium model', 'Big model',
  ])
  expect(row('Small model').textContent).toContain('Fits')
  expect(row('Medium model').textContent).toContain('Tight fit')
  expect(row('Big model').textContent).toContain('Doesn’t fit')
})

it('downloads a model by ID and asks before resuming one that does not fit', async () => {
  mockApi()
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await mount()
  await click(button('Download', row('Small model')))
  expect(mocked).toHaveBeenCalledWith('/api/local/modelos', { method: 'POST', body: '{"id":"small"}' })

  await click(button('Resume', row('Big model')))
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('very slow or fail to load'))
  expect(mocked).not.toHaveBeenCalledWith('/api/local/modelos', { method: 'POST', body: '{"id":"big"}' })
  confirm.mockReturnValue(true)
  await click(button('Resume', row('Big model')))
  expect(mocked).toHaveBeenCalledWith('/api/local/modelos', { method: 'POST', body: '{"id":"big"}' })
})

it('shows a download failure and retries by ID from both model lists', async () => {
  mockApi()
  const mockGet = mocked.getMockImplementation()!
  const failed = { ...installed[0], id: 'small', estado: 'error', error: 'Download interrupted.' }
  mocked.mockImplementation(async (url, options) => {
    if (!options?.method && url === '/api/local/catalogo') {
      return { modelos: catalog.map(model => model.id === failed.id ? { ...model, ...failed } : model) }
    }
    if (!options?.method && url === '/api/local/modelos') return { modelos: [failed] }
    return mockGet(url, options)
  })
  await mount()

  for (const name of ['Small model', failed.id]) {
    const model = row(name)
    expect([...model.querySelectorAll('[data-slot="badge"]')].map(badge => badge.textContent)).toContain('Error')
    expect(model.querySelector('[role="alert"]')?.textContent).toBe(failed.error)
    mocked.mockClear()
    await click(button('Retry', model))
    expect(mocked).toHaveBeenCalledWith('/api/local/modelos', { method: 'POST', body: '{"id":"small"}' })
  }
  expect(button('Delete', row(failed.id)).disabled).toBe(false)
})

it('disables downloads and explains how to enable them when the engine is missing', async () => {
  mockApi(noEngine, [])
  await mount()
  expect(button('Download', row('Small model')).disabled).toBe(true)
  expect(button('Resume', row('Big model')).disabled).toBe(true)
  expect(container.textContent).toContain('Install the engine first')
  expect(container.textContent).toContain('No models installed.')
})

it('confirms deletion before sending the encoded model ID', async () => {
  mockApi()
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const request = [`/api/local/modelos?id=${encodeURIComponent(installedId)}`, { method: 'DELETE' }]
  await mount()
  expect(row(installedId).textContent).toContain('Loaded')
  await click(button('Delete', row('Medium model')))
  expect(confirm).toHaveBeenCalledWith('Delete Medium model from this PC?')
  expect(mocked).not.toHaveBeenCalledWith(...request)
  confirm.mockReturnValue(true)
  await click(button('Delete', row(installedId)))
  expect(mocked).toHaveBeenCalledWith(...request)
})

it('lists and deletes installed models while the server is off', async () => {
  mockApi({ servidor: { ...status.servidor, estado: 'apagado' } }, [{ ...installed[0], estado: 'descargado' }])
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await mount()
  const model = row(installedId)
  expect(model.textContent).toContain('Installed')
  await click(button('Delete', model))
  expect(mocked).toHaveBeenCalledWith(`/api/local/modelos?id=${encodeURIComponent(installedId)}`, { method: 'DELETE' })
})

it('searches Hugging Face, displays quantization options and downloads the selected file', async () => {
  mockApi()
  await mount()
  enterSearch('e')
  expect(button('Search').disabled).toBe(true)
  enterSearch(' example gguf ')
  await click(button('Search'))
  expect(mocked).toHaveBeenCalledWith('/api/local/buscar?q=example%20gguf')
  expect(row(repo).textContent).toContain('Downloads: 123')
  await click(button(repo))
  expect(mocked).toHaveBeenCalledWith('/api/local/buscar/archivos?repo=org%2Fexample-gguf')
  expect(row(repo).textContent).toContain('Q4_K_M · 3.0 GB')
  await click(button('Download', row(repo)))
  expect(mocked).toHaveBeenCalledWith('/api/local/modelos', { method: 'POST', body: JSON.stringify({ id: remoteId }) })
})

it('disables all management controls for a remote PC', async () => {
  mockApi({ puedeGestionar: false })
  await mount()
  expect(container.textContent).toContain('You can only manage local models from the PC running Labcron')
  const controls = [...container.querySelectorAll('button, [role="switch"], input[type="search"]')]
  expect(controls.length).toBeGreaterThan(5)
  for (const control of controls) expect(control.matches(':disabled, [aria-disabled="true"]')).toBe(true)
})

it('sends server and settings changes and displays the API error in a toast', async () => {
  mockApi()
  const mockGet = mocked.getMockImplementation()!
  mocked.mockImplementation(async (url, options) => {
    if (url === '/api/local/servidor/apagar') throw new Error('Could not stop the process')
    return mockGet(url, options)
  })
  await mount()
  await click(button('Stop'))
  expect(mocked).toHaveBeenCalledWith('/api/local/servidor/apagar', { method: 'POST' })
  expect(toast.error).toHaveBeenCalledWith('Could not stop the process')
  await click(container.querySelector<HTMLElement>('[role="switch"]')!)
  expect(mocked).toHaveBeenCalledWith('/api/local/ajustes', { method: 'PUT', body: '{"autoArranque":false}' })
})

it('polls more quickly during an active download, including while the server is off', async () => {
  vi.useFakeTimers()
  mockApi({ servidor: { ...status.servidor, estado: 'apagado' } })
  await mount()
  mocked.mockClear()
  await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
  expect(mocked).not.toHaveBeenCalled()

  const mockGet = mocked.getMockImplementation()!
  mocked.mockImplementation(async (url, options) => {
    if (url === '/api/local/modelos') return { modelos: [{ ...installed[0], estado: 'descargando', progreso: 25 }] }
    return mockGet(url, options)
  })
  await act(async () => { await client.invalidateQueries({ queryKey: ['local-models', 'modelos'] }) })
  await flush()
  mocked.mockClear()
  await act(async () => { await vi.advanceTimersByTimeAsync(1510) })
  expect(mocked).toHaveBeenCalledWith('/api/local/estado')
  expect(mocked).toHaveBeenCalledWith('/api/local/catalogo')
  expect(mocked).toHaveBeenCalledWith('/api/local/modelos')
})

it('includes the local model keys in all 60 locales', () => {
  const directory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../i18n/locales')
  const files = readdirSync(directory).filter(file => file.endsWith('.json'))
  const en = JSON.parse(readFileSync(path.join(directory, 'en.json'), 'utf8'))
  const es = JSON.parse(readFileSync(path.join(directory, 'es.json'), 'utf8'))
  const onlyEsEn = [
    'bestForPc', 'recommendedUnsloth', 'recommendedUnslothSource', 'recommendedUnslothHardware',
    'recommendedUnslothHardwareNoGpu', 'recommendedUnslothLegend',
  ]
  expect(files).toHaveLength(60)
  expect(Object.keys(es.localModels).sort()).toEqual(Object.keys(en.localModels).sort())
  for (const file of files) {
    const dictionary = JSON.parse(readFileSync(path.join(directory, file), 'utf8'))
    expect(dictionary.nav.localModels, file).toEqual(expect.any(String))
    const expected = file === 'en.json' || file === 'es.json'
      ? Object.keys(en.localModels).sort()
      : Object.keys(en.localModels).filter(k => !onlyEsEn.includes(k)).sort()
    expect(Object.keys(dictionary.localModels).sort(), file).toEqual(expected)
    expect(dictionary.localModels.modelState.error, file).toBe('Error')
    expect(dictionary.localModels.retry, file).toBe(file === 'es.json' ? 'Reintentar' : 'Retry')
  }
})

it('shows the recommended for agents section with update now button', async () => {
  const recomendados = {
    fecha: new Date().toISOString(),
    modelos: [
      {
        id: 'ggml-org/test-model-GGUF:Q4_K_M',
        nombre: 'Test Model',
        repo: 'ggml-org/test-model-GGUF',
        quant: 'Q4_K_M',
        tamanoMb: 1024,
        ramMinMb: 2224,
        contexto: 16384,
        vision: false,
        herramientas: true,
        descargas: 100,
        likes: 10,
        publicado: new Date().toISOString(),
        nuevo: true,
        encaja: 'si',
        estado: 'no',
        progreso: null,
        error: null,
      },
    ],
  }
  function mockApiWithRecomendados(statusChanges: Record<string, unknown> = {}) {
    mocked.mockImplementation(async (url, options) => {
      if (options?.method) return {}
      if (url === '/api/local/estado') return { ...status, ...statusChanges }
      if (url === '/api/local/strata') return { soportado: false }
      if (url === '/api/local/catalogo') return { modelos: catalog }
      if (url === '/api/local/modelos') return { modelos: installed }
      if (url === '/api/local/recomendados') return recomendados
      if (url === '/api/local/buscar?q=example%20gguf') return { resultados: [{ repo, descargas: 123, likes: 8 }] }
      if (url === '/api/local/buscar/archivos?repo=org%2Fexample-gguf') {
        return { opciones: [{ id: remoteId, quant: 'Q4_K_M', tamanoMb: 3072 }] }
      }
      throw new Error(`Unexpected request: ${url}`)
    })
  }
  mockApiWithRecomendados()
  await mount()

  expect(container.textContent).toContain('Recommended for agents')
  expect(container.textContent).toContain('Updated once a day from Hugging Face · last update')
  expect(container.textContent).toContain(new Date(recomendados.fecha).toLocaleString())
  expect(container.textContent).toContain('Update now')
  expect(container.textContent).toContain('Test Model')
  expect(container.textContent).toContain('New')
  expect(button('Update now')).toBeDefined()
})

it('shows no recommendations when list is empty', async () => {
  function mockApiEmptyRecomendados(statusChanges: Record<string, unknown> = {}) {
    mocked.mockImplementation(async (url, options) => {
      if (options?.method) return {}
      if (url === '/api/local/estado') return { ...status, ...statusChanges }
      if (url === '/api/local/strata') return { soportado: false }
      if (url === '/api/local/catalogo') return { modelos: catalog }
      if (url === '/api/local/modelos') return { modelos: installed }
      if (url === '/api/local/recomendados') return { fecha: null, modelos: [] }
      if (url === '/api/local/buscar?q=example%20gguf') return { resultados: [{ repo, descargas: 123, likes: 8 }] }
      if (url === '/api/local/buscar/archivos?repo=org%2Fexample-gguf') {
        return { opciones: [{ id: remoteId, quant: 'Q4_K_M', tamanoMb: 3072 }] }
      }
      throw new Error(`Unexpected request: ${url}`)
    })
  }
  mockApiEmptyRecomendados()
  await mount()

  expect(container.textContent).toContain('Recommended for agents')
  expect(container.textContent).toContain('No recommendations yet')
  expect(container.textContent).toContain('No data yet')
})

it('shows the PC recommendation first, followed by the other Qwen4 variants in RAM order', async () => {
  const qwen4 = { ...catalogBase, estado: 'no', fuente: 'unsloth', destacado: true }
  mocked.mockImplementation(async (url, options) => {
    if (options?.method) return {}
    if (url === '/api/local/estado') {
      return { ...status, hardware: { ...status.hardware, ramTotalMb: 24576, gpus: [{ nombre: 'NVIDIA', vramMb: 8192 }] } }
    }
    if (url === '/api/local/strata') return { soportado: false }
    if (url === '/api/local/catalogo') return {
      modelos: [
        ...catalog,
        { ...qwen4, id: 'unsloth/Qwen4-35B-A3B-GGUF:Q4_K_XL', version: 'UD-Q4_K_XL', nombre: 'Qwen4 35B · Máxima calidad', encaja: 'justo', ramMinMb: 25600 },
        { ...catalogBase, id: 'unsloth/Qwen3.5-4B-GGUF:Q4_K_XL', version: 'UD-Q4_K_XL', nombre: 'Qwen3.5 4B U', encaja: 'si', ramMinMb: 4356, estado: 'no', fuente: 'unsloth' },
        { ...qwen4, id: 'unsloth/Qwen4-35B-A3B-GGUF:IQ2_XXS', version: 'UD-IQ2_XXS', nombre: 'Qwen4 35B · Liviana', encaja: 'si', ramMinMb: 12288 },
        { ...qwen4, id: 'unsloth/Qwen4-35B-A3B-GGUF:IQ4_XS', version: 'UD-IQ4_XS', nombre: 'Qwen4 35B · Alta calidad', encaja: 'si', ramMinMb: 21504, paraTuPc: true },
        { ...qwen4, id: 'unsloth/Qwen4-35B-A3B-GGUF:Q3_K_XL', version: 'UD-Q3_K_XL', nombre: 'Qwen4 35B · Equilibrada', encaja: 'si', ramMinMb: 17408 },
        { ...catalogBase, id: 'unsloth/Qwen3.5-2B-GGUF:Q4_K_XL', version: 'UD-Q4_K_XL', nombre: 'Qwen3.5 2B U', encaja: 'si', ramMinMb: 2558, estado: 'no', fuente: 'unsloth' },
      ],
    }
    if (url === '/api/local/modelos') return { modelos: installed }
    throw new Error(`Unexpected request: ${url}`)
  })
  await mount()
  const card = container.querySelector('#unsloth')
  expect(card?.textContent).toContain('Recommended by Unsloth')
  expect(card?.textContent).toContain('Picked for your PC: 8.0 GB graphics card and 24.0 GB of RAM.')
  expect(card?.textContent).toContain('Best for your PC: the version that runs best on your computer. Tight fit: it works, but close other heavy programs while you use it.')
  expect(card?.textContent).not.toContain('Featured')
  const badges = [...(card?.querySelectorAll('[data-slot="badge"]') ?? [])]
    .filter(badge => badge.textContent === 'Best for your PC')
  expect(badges).toHaveLength(1)
  expect(badges[0].closest('li')).toBe(row('Qwen4 35B · Alta calidad'))
  expect(badges[0].getAttribute('data-variant')).toBe('default')
  const names = [...(card?.querySelectorAll('li h3') ?? [])].map(el => el.textContent)
  expect(names).toEqual([
    'Qwen4 35B · Alta calidad (UD-IQ4_XS)', 'Qwen4 35B · Liviana (UD-IQ2_XXS)', 'Qwen4 35B · Equilibrada (UD-Q3_K_XL)', 'Qwen4 35B · Máxima calidad (UD-Q4_K_XL)',
    'Qwen3.5 4B U (UD-Q4_K_XL)', 'Qwen3.5 2B U (UD-Q4_K_XL)',
  ])
})

it('shows the RAM summary when the GPU memory is unknown', async () => {
  mockApi({ hardware: { ...status.hardware, gpus: [{ nombre: 'GPU', vramMb: null }] } })
  await mount()
  expect(container.querySelector('#unsloth')?.textContent).toContain('Picked for your PC: no graphics card and 16.0 GB of RAM.')
})

it('shows the model version next to the name in catalog rows', async () => {
  const qwen4 = { ...catalogBase, estado: 'no', fuente: 'unsloth', destacado: true }
  mocked.mockImplementation(async (url, options) => {
    if (options?.method) return {}
    if (url === '/api/local/estado') return status
    if (url === '/api/local/strata') return { soportado: false }
    if (url === '/api/local/catalogo') return {
      modelos: [
        { ...catalogBase, id: 'ggml-org/gemma-3-4b-GGUF:Q4_K_M', nombre: 'Gemma 3 4B · Equilibrado', encaja: 'si', ramMinMb: 4096, estado: 'no' },
        { ...qwen4, id: 'unsloth/Qwen4-35B-A3B-GGUF:IQ2_XXS', version: 'UD-IQ2_XXS', nombre: 'Qwen4 35B · Liviana', encaja: 'si', ramMinMb: 12288 },
      ],
    }
    if (url === '/api/local/modelos') return { modelos: [] }
    if (url === '/api/local/recomendados') return { fecha: null, modelos: [] }
    throw new Error(`Unexpected request: ${url}`)
  })
  await mount()
  expect(row('Qwen4 35B · Liviana').querySelector('h3')?.textContent).toBe('Qwen4 35B · Liviana (UD-IQ2_XXS)')
  expect(row('Gemma 3 4B · Equilibrado').querySelector('h3')?.textContent).toBe('Gemma 3 4B · Equilibrado (Q4_K_M)')
})
