// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import StrataMonitor, { type MonitorStrata } from './strata-monitor'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))

const mocked = vi.mocked(apiFetch)
const generating: Extract<MonitorStrata, { encendido: true }> = {
  encendido: true,
  actualizado: 1_765_000_000_000,
  modelo: { nombre: 'Qwen', contextoMax: 1000, backend: 'Vulkan' },
  vivo: {
    estado: 'generating', enCola: 0, promptLeido: 400, promptTotal: 400, generados: 50,
    maxTokens: 200, reusados: 100, segundos: 2, tokS: 24.5,
  },
  hardware: {
    gpu: 'GPU', gpuUso: 80, vramUsadaMb: 4096, vramTotalMb: 8192, gpuTempC: 65,
    gpuW: 120, gpuWMax: 200, cpuUso: 20, ramUsadaMb: 8192, ramTotalMb: 16384,
  },
  historial: { tokS: [20, 24.5], gpuUso: [60, 80] },
  peticiones: [{
    id: 'req-1', hora: 1_765_000_000_000, fin: 'stop', promptTokens: 120, reusados: 10,
    salida: 50, prefillTokS: 200, decodeTokS: 24.5, segundos: 2.5,
  }],
  totales: { peticiones: 1, promptTokens: 120, salidaTokens: 50 },
}

let root: Root
let container: HTMLDivElement
let client: QueryClient

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  mocked.mockReset()
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  client = new QueryClient()
})

afterEach(() => {
  act(() => root.unmount())
  client.clear()
  container.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function mount() {
  await act(async () => root.render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale="en">
        <MemoryRouter>
          <StrataMonitor />
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  ))
  if (!vi.isFakeTimers()) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  }
}

it('shows generating status, progress, metrics, history and the recent request', async () => {
  mocked.mockResolvedValue(generating)
  await mount()

  expect(mocked).toHaveBeenCalledWith('/api/local/strata/monitor', { signal: expect.any(AbortSignal) })
  expect(container.querySelector('[aria-live="polite"] [data-slot="badge"]')?.textContent).toBe('Generating')
  expect(container.querySelector<HTMLProgressElement>('[role="progressbar"]')?.value).toBe(25)
  expect(container.textContent).toContain('Qwen')
  expect(container.textContent).toContain('24.5 t/s')
  expect(container.textContent).toContain('4.0 / 8.0 GB')
  expect(container.textContent).toContain('45%')
  expect(container.querySelectorAll('svg[role="img"] polyline')).toHaveLength(2)
  expect(container.querySelectorAll('th[scope="col"]')).toHaveLength(8)
  expect([...container.querySelectorAll('tbody td')].map(cell => cell.textContent)).toEqual([
    new Date(generating.peticiones[0].hora).toLocaleTimeString('en'), 'stop', '120', '10', '50', '200', '24.5', '2.5',
  ])
})

it('uses prompt progress and context while reading before any output tokens', async () => {
  mocked.mockResolvedValue({
    ...generating,
    vivo: { ...generating.vivo, estado: 'reading', promptLeido: 100, generados: null },
  })
  await mount()

  expect(container.querySelector('[data-slot="badge"]')?.textContent).toBe('Reading the prompt')
  expect(container.querySelector<HTMLProgressElement>('[role="progressbar"]')?.value).toBe(25)
  expect(container.textContent).toContain('40%')
})

it('links to local models when Strata is off', async () => {
  mocked.mockResolvedValue({ encendido: false })
  await mount()

  expect(container.textContent).toBe('Strata is off. Turn it on in Local models.')
  expect(container.querySelector('a')?.getAttribute('href')).toBe('/locales')
})

it('shows the message from a 502 API error', async () => {
  mocked.mockRejectedValue(Object.assign(new Error('Strata did not respond'), { status: 502 }))
  await mount()

  expect(container.querySelector('[role="alert"]')?.textContent).toBe('Strata did not respond')
})

it('shows dashes for missing metrics and context and a message for empty history', async () => {
  mocked.mockResolvedValue({
    ...generating,
    vivo: { ...generating.vivo, estado: 'idle', segundos: null, tokS: null },
    hardware: {
      gpu: null, gpuUso: null, vramUsadaMb: null, vramTotalMb: null, gpuTempC: null,
      gpuW: null, gpuWMax: null, cpuUso: null, ramUsadaMb: null, ramTotalMb: null,
    },
    historial: { tokS: [], gpuUso: [] },
    peticiones: [],
  })
  await mount()

  expect([...container.querySelectorAll('.grid p')].map(metric => metric.textContent)).toEqual(Array(8).fill('—'))
  expect(container.textContent).toContain('No requests yet')
  expect(container.querySelector('table')).toBeNull()
  expect(container.querySelector('[role="progressbar"]')).toBeNull()
})

it('polls at the state intervals and pauses with the tab hidden', async () => {
  vi.useFakeTimers()
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  mocked.mockResolvedValueOnce(generating)
    .mockResolvedValueOnce({ ...generating, vivo: { ...generating.vivo, estado: 'idle' } })
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValue({ encendido: false })
  await mount()

  for (const [calls, interval] of [[1, 1000], [2, 3000], [3, 10000], [4, 10000]]) {
    await act(() => vi.advanceTimersByTimeAsync(interval - 1))
    expect(mocked).toHaveBeenCalledTimes(calls)
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(mocked).toHaveBeenCalledTimes(calls + 1)
  }

  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await act(() => vi.advanceTimersByTimeAsync(10_000))
  expect(mocked).toHaveBeenCalledTimes(5)
})
