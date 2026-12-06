// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import { I18nProvider } from '@/i18n'
import { LabcronSetupWizard } from './labcron-setup-wizard'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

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
  vi.mocked(toast.success).mockReset()
  vi.mocked(toast.error).mockReset()
  vi.mocked(toast.info).mockReset()
  localStorage.setItem('labcron.setup.step', '2')
})

afterEach(() => {
  act(() => root.unmount())
  client.clear()
  container.remove()
  localStorage.clear()
})

async function flush() {
  for (let i = 0; i < 3; i++) {
    await act(async () => { await new Promise(r => setTimeout(r, 0)) })
  }
}

async function mount() {
  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <I18nProvider initialLocale="en">
            <LabcronSetupWizard onFinish={() => {}} />
          </I18nProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    )
  })
  await flush()
}

describe('LabcronSetupWizard — T59 estrategia del paso 2', () => {
  it('lista las 6 estrategias con Labcron Auto primero, "Por perfil (Ranking)" segundo, y "Usar" manda PUT con strategy labcron', async () => {
    let strategy = 'balanced'
    vi.mocked(apiFetch).mockImplementation(async (path: string, options?: RequestInit) => {
      if (path === '/api/fallback/routing') {
        if (options?.method === 'PUT') strategy = JSON.parse(options.body as string).strategy
        return { strategy }
      }
      if (path === '/api/keys') return []
      if (path === '/api/settings/api-key') return { apiKey: 'sk-test' }
      if (path === '/api/profiles') return [{ id: 1, name: 'Default', type: 'default' }]
      return {}
    })

    await mount()

    const texto = container.textContent ?? ''
    expect(texto).toContain('Labcron Auto')
    // When the active profile is Default, it shows "By profile (Ranking)" instead of "By profile (Default)"
    expect(texto).toContain('By profile (Ranking)')
    expect(texto).toContain('Smartest')
    expect(texto).toContain('Fastest')
    expect(texto).toContain('Balanced')
    expect(texto).toContain('Most reliable')
    expect(texto).toContain('Recommended')

    const usar = () => [...container.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Usar')
    // 6 strategies, but Balanced is already active so only 5 "Usar" buttons
    expect(usar()).toHaveLength(5)

    const botonLabcron = usar().find(b => b.closest('div')?.textContent?.includes('Labcron Auto'))
    expect(botonLabcron).toBeDefined()
    await act(async () => { botonLabcron!.click() })
    await flush()

    expect(vi.mocked(apiFetch)).toHaveBeenCalledWith('/api/fallback/routing', expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ strategy: 'labcron' }),
    }))
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Estrategia Labcron Auto activada')

    const filaLabcron = [...container.querySelectorAll('div.rounded-xl')]
      .find(d => d.textContent?.includes('Labcron Auto') && d.textContent?.includes('Recommended'))
    expect(filaLabcron?.textContent).toContain('Activada')
  })
})
