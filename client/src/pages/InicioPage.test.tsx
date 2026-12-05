// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import InicioPage, { COMANDO_INSTALAR } from './InicioPage'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn(), API_BASE: '', getToken: () => null }))
vi.mock('@/components/inicio-actualizaciones', () => ({ InicioActualizaciones: () => null }))

const mocked = vi.mocked(apiFetch)
const ids = ['git', 'git-bash', 'node', 'claude', 'codex', 'opencode', 'gemini', 'skill-orquestador', 'skill-codex',
  'login-claude', 'login-codex', 'clave-labcron', 'keys-proveedores', 'carpeta-proyectos']

function instalacion(faltan: string[], instalador: boolean) {
  return {
    items: ids.map(id => ({ id, ok: !faltan.includes(id), ...(id === 'keys-proveedores' && { detalle: '3' }) })),
    instalador,
  }
}

let root: Root
let container: HTMLDivElement

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  mocked.mockReset()
  vi.stubGlobal('fetch', vi.fn(async () => new Response(
    JSON.stringify({ carpetas: ['C:\\Users\\cliente\\proyectos\\tienda'], puedeAbrir: true }),
    { headers: { 'Content-Type': 'application/json', 'X-Orquestador-Codex-Api': 'false' } },
  )))
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

async function flush() {
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) })
}

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  act(() => root.render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale="en">
        <MemoryRouter>
          <InicioPage />
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  ))
  await flush()
}

const boton = (texto: string) => [...container.querySelectorAll('button')]
  .find(b => b.textContent?.trim() === texto) as HTMLButtonElement | undefined

it('abre orq-code (Codex) en la única carpeta con modo codex', async () => {
  mocked.mockImplementation(async (ruta: string) => {
    if (ruta === '/api/labcron/instalacion') return instalacion([], true)
    if (ruta === '/api/labcron/iniciar-orquestador') return { ok: true }
    throw new Error(`inesperado ${ruta}`)
  })
  await mount()

  expect(boton('Claude')).toBeTruthy()
  expect(boton('Codex with API key')).toBeUndefined()
  expect(container.textContent).toContain('Provider keys: 3.')
  expect(container.textContent).toContain('All set.')
  await act(async () => boton('orq-code (Codex)')!.click())
  await flush()

  const llamada = mocked.mock.calls.find(([ruta]) => ruta === '/api/labcron/iniciar-orquestador')
  expect(JSON.parse(String(llamada?.[1]?.body))).toEqual({
    modo: 'codex', cwd: 'C:\\Users\\cliente\\proyectos\\tienda', continuar: false,
  })
})

it('muestra qué hacer con lo que falta y abre el instalador', async () => {
  mocked.mockImplementation(async (ruta: string) => {
    if (ruta === '/api/labcron/instalacion') return instalacion(['login-codex', 'keys-proveedores'], true)
    if (ruta === '/api/labcron/instalacion/completar') return { ok: true }
    throw new Error(`inesperado ${ruta}`)
  })
  await mount()

  expect(container.textContent).toContain('Codex sign-in')
  expect(container.textContent).toContain('codex login')
  expect(container.textContent).toContain('Add free keys in Keys.')
  expect(container.textContent).not.toContain('All set.')
  expect(container.textContent).not.toContain(COMANDO_INSTALAR)
  await act(async () => boton('Install what is missing')!.click())
  await flush()
  expect(mocked).toHaveBeenCalledWith('/api/labcron/instalacion/completar', { method: 'POST' })
})

it('sin instalador muestra el comando para copiar en vez del botón', async () => {
  mocked.mockImplementation(async (ruta: string) => {
    if (ruta === '/api/labcron/instalacion') return instalacion(['skill-orquestador'], false)
    throw new Error(`inesperado ${ruta}`)
  })
  await mount()

  expect(boton('Install what is missing')).toBeUndefined()
  expect(container.textContent).toContain(COMANDO_INSTALAR)
  expect(boton('Copy')).toBeTruthy()
})
