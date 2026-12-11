// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { LabcronSetupWizard } from './labcron-setup-wizard'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))

it('filtra los proveedores del asistente por grupo y muestra los totales', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.mocked(apiFetch).mockResolvedValue([])
  localStorage.setItem('labcron.setup.step', '1')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)

  try {
    await act(async () => root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <I18nProvider initialLocale="es"><LabcronSetupWizard onFinish={() => {}} /></I18nProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    ))

    const [gratis, suscripcion] = container.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')
    const buscador = () => container.querySelector('input[aria-label="Buscar proveedor gratis"]')
    const filas = () => [...container.querySelectorAll('tr.border-t')].map(fila => fila.firstElementChild?.firstChild?.textContent)
    const pagados = ['ChatGPT (OpenAI)', 'Claude (Anthropic)', 'DeepSeek', 'Grok (xAI)', 'Kimi (Moonshot)']

    expect(gratis.getAttribute('aria-pressed')).toBe('true')
    expect(suscripcion.getAttribute('aria-pressed')).toBe('false')
    expect(buscador()).not.toBeNull()
    expect(filas()).toEqual(expect.arrayContaining(['Gemini (Google AI Studio)', 'Groq']))

    const verTodos = [...container.querySelectorAll('button')].find(b => b.textContent?.startsWith('Ver todos los gratis'))!
    await act(async () => { verTodos.click() })
    const proveedoresGratis = filas()
    for (const nombre of pagados) expect(proveedoresGratis).not.toContain(nombre)
    expect(new Set(proveedoresGratis).size).toBe(proveedoresGratis.length)
    expect(gratis.textContent).toBe(`Proveedores gratis (${proveedoresGratis.length})`)
    expect(suscripcion.textContent).toBe('Proveedores con suscripción (5)')

    await act(async () => { suscripcion.click() })
    expect(gratis.getAttribute('aria-pressed')).toBe('false')
    expect(suscripcion.getAttribute('aria-pressed')).toBe('true')
    expect(buscador()).toBeNull()
    expect(filas()).toEqual(pagados)
    expect(container.textContent).toContain('Falta o comprobando')

    await act(async () => { gratis.click() })
    expect(buscador()).not.toBeNull()
    expect(filas()).toEqual(proveedoresGratis)
    expect(container.textContent).toContain('Falta o comprobando')
  } finally {
    act(() => root.unmount())
    client.clear()
    container.remove()
    localStorage.removeItem('labcron.setup.step')
    vi.unstubAllGlobals()
  }
})
