// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import CarpetaLlamaCpp from './carpeta-llamacpp'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn() } }))

const mocked = vi.mocked(apiFetch)
let root: Root
let container: HTMLDivElement

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  mocked.mockReset()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

it('lists the disks with free space and saves the chosen folder', async () => {
  mocked.mockImplementation(async (_url, options) => options?.method ? {} : {
    almacenamiento: {
      carpeta: 'C:\\m', porDefecto: 'C:\\m', automatica: true, libresGb: 40,
      opciones: [{ carpeta: 'C:\\m', libresGb: 40 }, { carpeta: 'D:\\Labcron-modelos', libresGb: 200 }],
    },
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  act(() => root.render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="en"><CarpetaLlamaCpp puedeGestionar /></I18nProvider>
      </QueryClientProvider>
    </StrictMode>,
  ))
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  const select = container.querySelector('select[aria-label="Where models are saved"]') as HTMLSelectElement
  expect([...select.options].map(o => o.textContent)).toEqual(['Default (C:\\m)', 'D:\\Labcron-modelos · 200 GB free'])
  act(() => {
    select.value = 'D:\\Labcron-modelos'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  expect(mocked).toHaveBeenCalledWith('/api/local/ajustes', { method: 'PUT', body: JSON.stringify({ carpeta: 'D:\\Labcron-modelos' }) })
  client.clear()
})
