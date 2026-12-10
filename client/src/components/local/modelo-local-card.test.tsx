// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import ModeloLocalCard from './modelo-local-card'
import type { EstadoStrata } from './strata-card'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn() } }))

const mocked = vi.mocked(apiFetch)

const strata: EstadoStrata = {
  soportado: true, instalado: true, version: 'b1', tarea: null,
  servidor: { estado: 'apagado', puerto: 3012, error: null },
  modelo: { id: null, familia: 'qwen4-35b-a3b', paquete: 'compact', descargado: true },
  modelos: [{ id: 'qwen4-35b-a3b', nombre: 'Qwen4-35B-A3B', descripcion: 'x' }],
  paquetes: [{ id: 'compact', nombre: 'Compact', tamanoMb: 11489, descargaMb: 23384, vramIdealGb: 12, recomendado: true, encaja: 'justo' }],
  ajustes: { enRouter: false, puerto: 3012, modelo: 'qwen4-35b-a3b', paquete: 'compact', razonamiento: 'off' },
  hardware: { ramGb: 32, vramGb: 8, recomendado: 'compact' },
  conflictoMotorLocal: false,
  almacenamiento: { carpeta: 'D:\\Strata-data', automatica: false, libresGb: 133, necesariosGb: 8, alcanza: true, opciones: [] },
  descarga: null,
}

type Estado = { servidor: { estado: string; error: string | null }; ajustes: { enRouter?: boolean; modelo?: string | null; razonamiento?: 'low' | 'medium' | 'high' }; motor: { instalado: boolean } }
const almacenamiento = {
  carpeta: 'C:\\m', porDefecto: 'C:\\m', automatica: true, libresGb: 40,
  opciones: [{ carpeta: 'C:\\m', libresGb: 40 }, { carpeta: 'D:\\Labcron-modelos', libresGb: 200 }],
}
const estado = (over: Partial<Estado> = {}): Estado & { almacenamiento: typeof almacenamiento } => ({
  servidor: { estado: 'apagado', error: null }, ajustes: { enRouter: true }, motor: { instalado: true }, almacenamiento, ...over,
})
const catalogo = [
  { id: 'unsloth/Qwen3.5-9B-GGUF:Q4_K_M', nombre: 'Qwen3.5 9B', tamanoMb: 5632, ramMinMb: 6160, encaja: 'si', estado: 'descargado' },
  { id: 'ggml-org/gemma-4-12B-it-GGUF:Q4_0', nombre: 'Gemma 4 12B', tamanoMb: 7168, ramMinMb: 9216, encaja: 'si', estado: 'no' },
  { id: 'ggml-org/gpt-oss-20b-GGUF:MXFP4', nombre: 'gpt-oss 20B', tamanoMb: 12288, ramMinMb: 14336, encaja: 'justo', estado: 'no' },
]
const instalados = [
  { id: 'unsloth/Qwen3.5-9B-GGUF:Q4_K_M', estado: 'descargado' },
  { id: 'mio/propio-GGUF:Q4_K_M', estado: 'descargado' },
]

let root: Root
let container: HTMLDivElement
let client: QueryClient

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  mocked.mockReset()
  try { localStorage.clear() } catch { /* sin almacenamiento */ }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

afterEach(() => {
  act(() => root.unmount())
  client.clear()
  container.remove()
  vi.unstubAllGlobals()
})

async function flush() {
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
}

function Ruta() {
  const location = useLocation()
  return <span data-testid="ruta">{location.pathname + location.hash}</span>
}

async function mount(local: Estado = estado(), cat: unknown = catalogo, locale: 'en' | 'es' = 'en') {
  mocked.mockImplementation(async (url, options) => {
    if (options?.method) return {}
    if (url === '/api/local/strata') return strata
    if (url === '/api/local/estado') return local
    if (url === '/api/local/catalogo') return { modelos: cat }
    if (url === '/api/local/modelos') return { modelos: instalados }
    throw new Error(`Unexpected request: ${url}`)
  })
  act(() => root.render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale={locale}>
          <MemoryRouter initialEntries={['/inicio']}>
            <Routes><Route path="*" element={<><ModeloLocalCard puedeGestionar /><Ruta /></>} /></Routes>
          </MemoryRouter>
        </I18nProvider>
      </QueryClientProvider>
    </StrictMode>,
  ))
  await flush()
}

const tab = (name: string) => [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(b => b.textContent === name)!
const button = (text: string) => [...container.querySelectorAll('button')].find(b => b.textContent?.trim() === text)
async function click(el: HTMLElement) { act(() => el.click()); await flush() }
const ruta = () => container.querySelector('[data-testid="ruta"]')?.textContent
const opciones = () => [...container.querySelectorAll<HTMLElement>('[role="option"]')]
async function abrirLista() { await click(container.querySelector('button[aria-haspopup="listbox"]') as HTMLElement) }

it('shows the Strata and llama.cpp tabs and starts on Strata, embedded without its own card', async () => {
  await mount()
  expect(tab('Strata').getAttribute('aria-selected')).toBe('true')
  expect(tab('llama.cpp').getAttribute('aria-selected')).toBe('false')
  expect(container.querySelectorAll('[role="heading"]')).toHaveLength(1)
  expect(container.textContent).toContain('Motor Local Strata · Qwen4-35B-A3B')
  expect(container.textContent).not.toContain('On: the router uses Strata')
  expect(container.textContent).not.toContain('Where models are saved')
})

it('starts on the llama.cpp tab when llama.cpp is on, with turn off', async () => {
  await mount(estado({ servidor: { estado: 'encendido', error: null } }))
  expect(tab('llama.cpp').getAttribute('aria-selected')).toBe('true')
  expect(container.textContent).toContain('llama.cpp local engine · Qwen3.5 9B')
  await click(button('Turn off')!)
  expect(mocked).toHaveBeenCalledWith('/api/local/servidor/apagar', { method: 'POST' })
})

it('llama.cpp muestra Bajo, Medio y Alto y guarda el nivel elegido', async () => {
  const local = estado({ ajustes: { razonamiento: 'medium' } })
  await mount(local, catalogo, 'es')
  await click(tab('llama.cpp'))
  // El diccionario en español se carga aparte: hasta entonces se ve el inglés.
  const label = await vi.waitFor(() => {
    const encontrado = [...container.querySelectorAll('label')]
      .find(el => el.querySelector('span')?.textContent === 'Razonamiento por defecto')
    if (!encontrado) throw new Error('Todavía no se ve en español.')
    return encontrado
  })
  const selector = label.control as HTMLSelectElement
  expect([...selector.options].map(o => [o.value, o.text])).toEqual([
    ['low', 'Bajo (recomendado)'], ['medium', 'Medio'], ['high', 'Alto'],
  ])
  expect(selector.value).toBe('medium')

  let completar!: (value: Estado['ajustes']) => void
  const guardado = new Promise<Estado['ajustes']>(resolve => { completar = resolve })
  mocked.mockImplementationOnce(() => guardado)
  act(() => {
    selector.value = 'high'
    selector.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await flush()
  expect(mocked).toHaveBeenCalledWith('/api/local/ajustes', { method: 'PUT', body: JSON.stringify({ razonamiento: 'high' }) })
  expect(selector.disabled).toBe(true)
  local.ajustes.razonamiento = 'high'
  completar(local.ajustes)
  await flush()
  expect(selector.disabled).toBe(false)
  expect(selector.value).toBe('high')
})

it('llama.cpp lists installed and not installed models and turns the engine on', async () => {
  await mount(estado({ ajustes: {} }))
  await click(tab('llama.cpp'))
  expect(container.querySelector('[aria-label="Use in the Labcron LLM Router"]')?.getAttribute('aria-checked')).toBe('false')
  await abrirLista()
  // Instalados primero, con su texto; después los demás del catálogo.
  expect(opciones().map(o => o.textContent)).toEqual([
    'Qwen3.5 9B (Q4_K_M)FitsInstalled5.5 GB',
    'mio/propio-GGUF:Q4_K_M (Q4_K_M)Installed',
    'Gemma 4 12B (Q4_0)FitsNot installedBest for your PC7.0 GB',
    'gpt-oss 20B (MXFP4)Tight fitNot installed12.0 GB',
  ])
  expect(opciones()[0].getAttribute('aria-selected')).toBe('true')
  await click(opciones()[1])
  expect(opciones()).toHaveLength(0)
  expect(mocked).toHaveBeenCalledWith('/api/local/ajustes', { method: 'PUT', body: JSON.stringify({ modelo: 'mio/propio-GGUF:Q4_K_M' }) })
  await click(button('Turn on')!)
  expect(mocked).toHaveBeenCalledWith('/api/local/servidor/encender', { method: 'POST' })
})

it('llama.cpp sends a not installed model to Local Models and remembers the choice', async () => {
  await mount()
  await click(tab('llama.cpp'))
  await abrirLista()
  await click(opciones().find(o => o.textContent?.startsWith('Gemma 4 12B'))!)
  expect(localStorage.getItem('labcron.llamacpp.modelo')).toBe('ggml-org/gemma-4-12B-it-GGUF:Q4_0')
  expect(button('Turn on')).toBeUndefined()
  await click(button('Download in Local Models')!)
  expect(ruta()).toBe('/locales#recomendados')
})

it('llama.cpp without the engine offers to set it up, and the switch saves enRouter', async () => {
  await mount(estado({ motor: { instalado: false } }))
  await click(tab('llama.cpp'))
  await click(container.querySelector('[aria-label="Use in the Labcron LLM Router"]') as HTMLElement)
  expect(mocked).toHaveBeenCalledWith('/api/local/ajustes', { method: 'PUT', body: JSON.stringify({ enRouter: false }) })
  await click(button('Set up llama.cpp')!)
  expect(ruta()).toBe('/locales')
})

it('llama.cpp prefers server ajustes.modelo over localStorage and migrates localStorage once when missing', async () => {
  localStorage.setItem('labcron.llamacpp.modelo', 'unsloth/Qwen3.5-9B-GGUF:Q4_K_M')
  await mount(estado({ ajustes: { enRouter: true, modelo: 'ggml-org/gemma-4-12B-it-GGUF:Q4_0' } }))
  await click(tab('llama.cpp'))
  expect(container.textContent).toContain('llama.cpp local engine · Gemma 4 12B')
  expect(mocked).not.toHaveBeenCalledWith('/api/local/ajustes', expect.anything())

  act(() => root.unmount())
  root = createRoot(container)
  client.clear()
  mocked.mockReset()
  localStorage.setItem('labcron.llamacpp.modelo', 'mio/propio-GGUF:Q4_K_M')
  await mount(estado({ ajustes: { enRouter: true, modelo: null } }))
  await click(tab('llama.cpp'))
  expect(container.textContent).toContain('llama.cpp local engine · mio/propio-GGUF:Q4_K_M')
  const puts = mocked.mock.calls.filter(([url, opts]) => url === '/api/local/ajustes' && opts?.method === 'PUT')
  expect(puts).toEqual([['/api/local/ajustes', { method: 'PUT', body: JSON.stringify({ modelo: 'mio/propio-GGUF:Q4_K_M' }) }]])
})

it('llama.cpp marks the Qwen4 destacado/paraTuPc as best, not the small model at the end, and shows the version', async () => {
  await mount(estado({ ajustes: { modelo: 'unsloth/Qwen4-35B-A3B-GGUF:Q4_K_XL' } }), [
    { id: 'unsloth/Qwen4-35B-A3B-GGUF:Q4_K_XL', version: 'UD-Q4_K_XL', nombre: 'Qwen4 35B', tamanoMb: 20480, ramMinMb: 21504, encaja: 'si', estado: 'no', destacado: true, paraTuPc: true },
    { id: 'unsloth/Qwen3.5-2B-GGUF:Q4_K_XL', version: 'UD-Q4_K_XL', nombre: 'Qwen3.5 2B', tamanoMb: 1400, ramMinMb: 2558, encaja: 'si', estado: 'no' },
  ])
  await click(tab('llama.cpp'))
  expect(container.textContent).toContain('llama.cpp local engine · Qwen4 35B (UD-Q4_K_XL)')
  expect(container.querySelector('button[aria-haspopup="listbox"]')?.textContent).toContain('Qwen4 35B (UD-Q4_K_XL)')
  await abrirLista()
  const qwen4 = opciones().find(o => o.textContent?.startsWith('Qwen4 35B'))!
  const small = opciones().find(o => o.textContent?.startsWith('Qwen3.5 2B'))!
  expect(qwen4.textContent).toContain('Best for your PC')
  expect(qwen4.textContent).toContain('(UD-Q4_K_XL)')
  expect(small.textContent).not.toContain('Best for your PC')
})

it('llama.cpp falls back to the model with the most ramMinMb that fits when none is paraTuPc', async () => {
  await mount(estado({ ajustes: {} }), [
    { id: 'unsloth/Qwen4-35B-A3B-GGUF:IQ2_XXS', version: 'UD-IQ2_XXS', nombre: 'Qwen4 35B · Liviana', tamanoMb: 12288, ramMinMb: 12288, encaja: 'no', estado: 'no', destacado: true },
    { id: 'ggml-org/gemma-4-12B-it-GGUF:Q4_0', nombre: 'Gemma 4 12B', tamanoMb: 7168, ramMinMb: 9216, encaja: 'si', estado: 'no' },
    { id: 'unsloth/Qwen3.5-2B-GGUF:Q4_K_XL', version: 'UD-Q4_K_XL', nombre: 'Qwen3.5 2B', tamanoMb: 1400, ramMinMb: 2558, encaja: 'si', estado: 'no' },
  ])
  await click(tab('llama.cpp'))
  await abrirLista()
  expect(opciones().find(o => o.textContent?.startsWith('Gemma 4 12B'))!.textContent).toContain('Best for your PC')
  expect(opciones().find(o => o.textContent?.startsWith('Qwen3.5 2B'))!.textContent).not.toContain('Best for your PC')
})
