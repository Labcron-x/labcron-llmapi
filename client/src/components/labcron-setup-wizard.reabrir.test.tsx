// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import { LabcronSetupWizard, reabrirAsistente } from './labcron-setup-wizard'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock('react-router-dom', () => ({
  Link: (props: { to: string; children?: React.ReactNode; className?: string }) => <a href={props.to} className={props.className}>{props.children}</a>,
}))

let root: Root
let container: HTMLDivElement
let client: QueryClient

beforeAll(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  localStorage.clear()
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  vi.mocked(apiFetch).mockReset()
  vi.mocked(toast.success).mockReset()
  vi.mocked(toast.error).mockReset()
  vi.mocked(toast.info).mockReset()
  vi.mocked(apiFetch).mockImplementation(async (path: string) => {
    if (path.startsWith('/api/analytics')) return []
    if (path === '/api/keys') return []
    if (path === '/api/fallback/routing') return { strategy: 'labcron' }
    if (path === '/api/settings/api-key') return { apiKey: 'freellmapi-test' }
    return {}
  })
})

afterEach(() => {
  act(() => root.unmount())
  client.clear()
  container.remove()
  localStorage.clear()
})

async function flush() {
  for (let i = 0; i < 4; i++) {
    await act(async () => { await new Promise(r => setTimeout(r, 0)) })
  }
}

async function mount() {
  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <LabcronSetupWizard onFinish={() => {}} />
      </QueryClientProvider>,
    )
  })
  await flush()
}

describe('LabcronSetupWizard — reabrir asistente', () => {
  it('sin nada en localStorage, se monta en la bienvenida', async () => {
    await mount()
    expect(container.textContent).toContain('Configura Labcron en 5 pasos')
    expect(container.textContent).not.toContain('Conecta tus proveedores de IA')
  })

  it('tras reabrirAsistente(), se monta en el paso de proveedores (no en la bienvenida)', async () => {
    localStorage.setItem('labcron.setup.completed', '1')
    localStorage.setItem('labcron.setup.step', '4')
    reabrirAsistente()
    await mount()
    expect(container.textContent).toContain('Conecta tus proveedores de IA')
    expect(container.textContent).not.toContain('Configura Labcron en 5 pasos')
  })
})
