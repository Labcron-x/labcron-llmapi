// @vitest-environment jsdom
import { act } from 'react'
import { reiniciarPruebaInicial } from './monitor-pc'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { type EgressData } from '@/components/egress-availability'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import MonitorPc, { type MonitorPcDatos } from './monitor-pc'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
const mocked = vi.mocked(apiFetch)

const datos: MonitorPcDatos = {
  hardware: { gpu: 'RTX', gpuUso: 5, vramUsadaMb: 5530, vramTotalMb: 6144, gpuTempC: 48, gpuW: 5.5, gpuWMax: 170, cpuUso: 19.1, ramUsadaMb: 29491, ramTotalMb: 32666 },
  historial: { gpuUso: [1, 5, 3], tokS: [0, 0, 0], routerTokS: [20, 40] },
  router: { tokS: 40 },
  strata: { encendido: false, tokS: null, contexto: null },
  peticiones: [{ id: 'a', hora: 0, fin: 'length', promptTokens: 23, reusados: 0, salida: 1, prefillTokS: 54.1, decodeTokS: null, segundos: 0.4 }],
}

const egressData: EgressData = {
  country: 'PE',
  checkedAtMs: Date.now(),
  verdicts: [
    { platform: 'openai', modelId: 'gpt-4', keyId: 1, verdict: 'available', httpStatus: 200, detail: 'OK', probedAtMs: Date.now(), stale: false },
    { platform: 'anthropic', modelId: 'claude-3', keyId: 2, verdict: 'available', httpStatus: 200, detail: 'OK', probedAtMs: Date.now(), stale: false },
    { platform: 'google', modelId: 'gemini-pro', keyId: null, verdict: 'throttled', httpStatus: 429, detail: 'Rate limited', probedAtMs: Date.now(), stale: false },
    { platform: 'groq', modelId: 'llama-3', keyId: 3, verdict: 'region_blocked', httpStatus: 403, detail: 'Region blocked', probedAtMs: Date.now(), stale: false },
  ],
}

let root: Root
let container: HTMLDivElement
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  mocked.mockReset()
  mocked.mockImplementation((url: string) => {
    if (url === '/api/local/pc') return Promise.resolve(datos as any)
    if (url === '/api/health/egress' || url === '/api/health/egress/probe') return Promise.resolve(egressData as any)
    return Promise.resolve(null as any)
  })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals() })

it('shows the PC metrics with Strata off and opens the recent requests', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => {
    root.render(<QueryClientProvider client={client}><I18nProvider initialLocale="en"><MonitorPc /></I18nProvider></QueryClientProvider>)
  })
  await act(async () => { await new Promise(r => setTimeout(r, 0)) })
  expect(mocked).toHaveBeenCalledWith('/api/local/pc', expect.anything())
  const text = container.textContent ?? ''
  expect(text).toContain('48 °C')
  expect(text).toContain('5.4 / 6.0 GB')
  expect(text).toContain('19.1%')
  expect(text).toContain('Router')
  expect(text).toContain('40 t/s')
  expect(text).toContain('Strata')
  expect(text).toContain('3')
  const boton = [...container.querySelectorAll('button')].find(b => b.textContent?.includes('Recent Requests'))!
  await act(async () => { boton.click() })
  expect(document.body.textContent).toContain('length')
  expect(document.body.textContent).toContain('54.1')
})

it('shows two Sparklines for Router and Strata in the speed card', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => {
    root.render(<QueryClientProvider client={client}><I18nProvider initialLocale="en"><MonitorPc /></I18nProvider></QueryClientProvider>)
  })
  await act(async () => { await new Promise(r => setTimeout(r, 0)) })
  const svgs = container.querySelectorAll('svg[role="img"]')
  expect(svgs.length).toBeGreaterThanOrEqual(2)
})

it('shows active AI health count and probes on click', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } })
  await act(async () => {
    root.render(<QueryClientProvider client={client}><I18nProvider initialLocale="en"><MonitorPc /></I18nProvider></QueryClientProvider>)
  })
  await act(async () => { await new Promise(r => setTimeout(r, 0)) })

  const botonSalud = [...container.querySelectorAll('button')].find(b => b.textContent?.includes('AI Health (No API)'))!
  expect(botonSalud.textContent).toContain('3')

  await act(async () => { botonSalud.click() })
  await act(async () => { await new Promise(r => setTimeout(r, 0)) })

  expect(mocked).toHaveBeenCalledWith('/api/health/egress/probe', { method: 'POST' })
})

it('prueba automática a los 5 s: antes de 5 s no hay POST /api/health/egress/probe; al avanzar 5 s hay exactamente uno', async () => {
  reiniciarPruebaInicial()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } })
  await act(async () => {
    root.render(<QueryClientProvider client={client}><I18nProvider initialLocale="en"><MonitorPc /></I18nProvider></QueryClientProvider>)
  })
  await act(async () => { await new Promise(r => setTimeout(r, 0)) })
  expect(mocked).not.toHaveBeenCalledWith('/api/health/egress/probe', { method: 'POST' })
  await act(async () => { await new Promise(r => setTimeout(r, 5010)) })
  expect(mocked).toHaveBeenCalledTimes(1)
  expect(mocked).toHaveBeenCalledWith('/api/health/egress/probe', { method: 'POST' })
})

it('prueba automática: al desmontar y volver a montar sigue habiendo uno solo', async () => {
  reiniciarPruebaInicial()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } })
  await act(async () => {
    root.render(<QueryClientProvider client={client}><I18nProvider initialLocale="en"><MonitorPc /></I18nProvider></QueryClientProvider>)
  })
  await act(async () => { await new Promise(r => setTimeout(r, 0)) })
  await act(async () => { await new Promise(r => setTimeout(r, 5010)) })
  expect(mocked).toHaveBeenCalledTimes(1)
  await act(async () => { root.unmount() })
  mocked.mockClear()
  reiniciarPruebaInicial()
  await act(async () => {
    root.render(<QueryClientProvider client={client}><I18nProvider initialLocale="en"><MonitorPc /></I18nProvider></QueryClientProvider>)
  })
  await act(async () => { await new Promise(r => setTimeout(r, 0)) })
  await act(async () => { await new Promise(r => setTimeout(r, 5010)) })
  expect(mocked).toHaveBeenCalledTimes(1)
  expect(mocked).toHaveBeenCalledWith('/api/health/egress/probe', { method: 'POST' })
})

it('prueba automática: desmontar antes de 5 s no llama; al montar de nuevo y avanzar 5 s se llama una vez', async () => {
  reiniciarPruebaInicial()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } })
  await act(async () => {
    root.render(<QueryClientProvider client={client}><I18nProvider initialLocale="en"><MonitorPc /></I18nProvider></QueryClientProvider>)
  })
  await act(async () => { await new Promise(r => setTimeout(r, 0)) })
  await act(async () => { root.unmount() })
  expect(mocked).not.toHaveBeenCalledWith('/api/health/egress/probe', { method: 'POST' })
  mocked.mockClear()
  reiniciarPruebaInicial()
  await act(async () => {
    root.render(<QueryClientProvider client={client}><I18nProvider initialLocale="en"><MonitorPc /></I18nProvider></QueryClientProvider>)
  })
  await act(async () => { await new Promise(r => setTimeout(r, 0)) })
  await act(async () => { await new Promise(r => setTimeout(r, 5010)) })
  expect(mocked).toHaveBeenCalledTimes(1)
  expect(mocked).toHaveBeenCalledWith('/api/health/egress/probe', { method: 'POST' })
})