// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import InicioPage, { COMANDO_INSTALAR } from './InicioPage'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn(), API_BASE: '', getToken: () => null }))
vi.mock('@/components/inicio-actualizaciones', () => ({ InicioActualizaciones: () => null }))
vi.mock('@/components/local/strata-card', () => ({ default: () => null }))
vi.mock('@/components/local/monitor-pc', () => ({ default: () => null }))
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const mocked = vi.mocked(apiFetch)
const ids = ['git', 'git-bash', 'node', 'claude', 'codex', 'opencode', 'gemini', 'skill-orquestador', 'skill-codex',
  'login-claude', 'login-codex', 'clave-labcron', 'keys-proveedores', 'carpeta-proyectos', 'acceso-directo']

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
  vi.mocked(toast.success).mockClear()
  vi.mocked(toast.error).mockClear()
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
    <StrictMode>
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="en">
          <MemoryRouter>
            <Routes>
              <Route path="/" element={<InicioPage />} />
              <Route path="/playground" element={<div>Playground</div>} />
            </Routes>
          </MemoryRouter>
        </I18nProvider>
      </QueryClientProvider>
    </StrictMode>,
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

const radio = (texto: string) => [...container.querySelectorAll('label')]
  .find(l => l.textContent?.trim() === texto)?.querySelector('input[type="radio"]') as HTMLInputElement | undefined
const cuerpoIniciar = () => JSON.parse(String(mocked.mock.calls
  .filter(([ruta]) => ruta === '/api/labcron/iniciar-orquestador').at(-1)?.[1]?.body))

it('con carpetas elige proyecto por defecto y la consulta nueva oculta lista y Retomar', async () => {
  mocked.mockImplementation(async (ruta: string) => {
    if (ruta === '/api/labcron/instalacion') return instalacion([], true)
    if (ruta === '/api/labcron/iniciar-orquestador') return { ok: true }
    throw new Error(`inesperado ${ruta}`)
  })
  await mount()

  expect(container.querySelector('fieldset legend')?.textContent).toBe('Where to open')
  expect(radio('In a project')!.checked).toBe(true)
  expect(container.querySelector('select')).toBeTruthy()
  await act(async () => radio('New chat, no project')!.click())
  expect(radio('New chat, no project')!.checked).toBe(true)
  expect(container.querySelector('select')).toBeNull()
  expect(container.querySelector('input[type="checkbox"]')).toBeNull()
  await act(async () => boton('Claude')!.click())
  await flush()
  expect(cuerpoIniciar()).toEqual({ modo: 'claude', consulta: true })

  await act(async () => radio('In a project')!.click())
  expect(container.querySelector('select')).toBeTruthy()
  await act(async () => boton('Claude')!.click())
  await flush()
  expect(cuerpoIniciar()).toEqual({ modo: 'claude', cwd: 'C:\\Users\\cliente\\proyectos\\tienda', continuar: false })
})

it('sin carpetas abre por defecto una consulta nueva', async () => {
  mocked.mockImplementation(async (ruta: string) => {
    if (ruta === '/api/labcron/instalacion') return instalacion([], true)
    if (ruta === '/api/labcron/iniciar-orquestador') return { ok: true }
    throw new Error(`inesperado ${ruta}`)
  })
  vi.stubGlobal('fetch', vi.fn(async () => new Response(
    JSON.stringify({ carpetas: [], puedeAbrir: true }),
    { headers: { 'Content-Type': 'application/json', 'X-Orquestador-Codex-Api': 'false' } },
  )))
  await mount()

  expect(radio('New chat, no project')!.checked).toBe(true)
  expect(container.querySelector('select')).toBeNull()
  expect(boton('orq-code (Codex)')!.disabled).toBe(false)
  await act(async () => boton('orq-code (Codex)')!.click())
  await flush()
  expect(cuerpoIniciar()).toEqual({ modo: 'codex', consulta: true })

  await act(async () => radio('In a project')!.click())
  expect(container.textContent).toContain('No folders yet')
  expect(boton('Claude')!.disabled).toBe(true)
})

it('muestra qué hacer con lo que falta y abre el instalador', async () => {
  mocked.mockImplementation(async (ruta: string) => {
    if (ruta === '/api/labcron/instalacion') return instalacion(['login-codex', 'keys-proveedores'], true)
    if (ruta === '/api/labcron/instalacion/completar') return { ok: true }
    throw new Error(`inesperado ${ruta}`)
  })
  await mount()

  expect(container.textContent).toContain('Codex sign-in')
  expect(container.textContent).toContain('Sign in to Codex in the terminal that opens.')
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

it('ofrece las acciones de sesión, keys e ícono y vuelve a revisar al crear el ícono', async () => {
  const pendientes = ['login-claude', 'login-codex', 'keys-proveedores']
  let iconoCreado = false
  mocked.mockImplementation(async (ruta: string) => {
    if (ruta === '/api/labcron/instalacion') return instalacion(iconoCreado ? pendientes : [...pendientes, 'acceso-directo'], true)
    if (ruta === '/api/labcron/instalacion/login') return { ok: true }
    if (ruta === '/api/labcron/instalacion/acceso-directo') {
      iconoCreado = true
      return { ok: true }
    }
    throw new Error(`inesperado ${ruta}`)
  })
  await mount()

  const login = [...container.querySelectorAll('button')].filter(b => b.textContent?.trim() === 'Sign in')
  expect(login).toHaveLength(2)
  for (const [i, agente] of ['claude', 'codex'].entries()) {
    await act(async () => login[i].click())
    await flush()
    expect(mocked).toHaveBeenCalledWith('/api/labcron/instalacion/login', {
      method: 'POST', body: JSON.stringify({ agente }),
    })
  }
  expect(toast.success).toHaveBeenCalledWith('A terminal opened. Sign in, then check again.')
  const keys = [...container.querySelectorAll('a')].find(a => a.textContent === 'Add keys')
  expect(keys?.getAttribute('href')).toBe('/keys')
  await act(async () => boton('Create shortcut')!.click())
  await flush()
  expect(mocked).toHaveBeenCalledWith('/api/labcron/instalacion/acceso-directo', { method: 'POST' })
  expect(boton('Create shortcut')).toBeUndefined()
})

it('muestra el mensaje del servidor si falla la creación del ícono', async () => {
  const mensaje = 'Falta el orquestador: usa «Completar instalación».'
  mocked.mockImplementation(async ruta => {
    if (ruta === '/api/labcron/instalacion') return instalacion(['acceso-directo'], false)
    throw new Error(mensaje)
  })
  await mount()
  await act(async () => boton('Create shortcut')!.click())
  await flush()
  expect(toast.error).toHaveBeenCalledWith(mensaje)
  expect(boton('Create shortcut')?.disabled).toBe(false)
})

it('guarda la clave una sola vez al cargar y consulta el estado de nuevo', async () => {
  let guardada = false
  mocked.mockImplementation(async ruta => {
    if (ruta === '/api/labcron/instalacion') return instalacion(guardada ? [] : ['clave-labcron'], true)
    if (ruta === '/api/labcron/instalacion/clave') {
      guardada = true
      return { ok: true, archivos: 1 }
    }
    throw new Error(`inesperado ${ruta}`)
  })
  await mount()

  const guardados = () => mocked.mock.calls.filter(([ruta]) => ruta === '/api/labcron/instalacion/clave')
  expect(guardados()).toEqual([['/api/labcron/instalacion/clave', { method: 'POST' }]])
  expect(toast.success).toHaveBeenCalledWith('Key saved for the orchestrator.')
  expect(container.textContent).toContain('All set.')
  expect(boton('Save key')).toBeUndefined()
  guardada = false
  await act(async () => boton('Check again')!.click())
  await flush()
  expect(guardados()).toHaveLength(1)
  expect(boton('Save key')?.disabled).toBe(false)
})

it('si falla el guardado automático permite un reintento manual', async () => {
  let guardados = 0
  mocked.mockImplementation(async ruta => {
    if (ruta === '/api/labcron/instalacion') return instalacion(guardados < 2 ? ['clave-labcron'] : [], true)
    if (ruta === '/api/labcron/instalacion/clave') {
      if (++guardados === 1) throw new Error('No se pudo guardar')
      return { ok: true, archivos: 1 }
    }
    throw new Error(`inesperado ${ruta}`)
  })
  await mount()
  expect(guardados).toBe(1)
  expect(toast.error).toHaveBeenCalledWith('Could not save the orchestrator key.')
  expect(boton('Save key')?.disabled).toBe(false)
  await act(async () => boton('Save key')!.click())
  await flush()
  expect(guardados).toBe(2)
  expect(boton('Save key')).toBeUndefined()
})

it('incluye los textos nuevos de Inicio en los dos idiomas', () => {
  const directorio = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../i18n/locales')
  const idiomas = readdirSync(directorio).filter(nombre => nombre.endsWith('.json'))
  const claves = [
    'missing.login', 'missing.loginOpened', 'missing.loginError', 'missing.addKeys', 'missing.createShortcut',
    'missing.shortcutError', 'missing.saveKey', 'missing.keySaved', 'missing.keyError',
    'items.accesoDirecto.name', 'items.accesoDirecto.fix',
    'agents.inProject', 'agents.newChat', 'agents.where',
  ]
  expect(idiomas).toHaveLength(2)
  for (const idioma of idiomas) {
    const { inicio } = JSON.parse(readFileSync(path.join(directorio, idioma), 'utf8'))
    for (const clave of claves) {
      const texto = clave.split('.').reduce((nodo, parte) => nodo?.[parte], inicio)
      expect(typeof texto === 'string' && texto.trim().length > 0, `${idioma}: inicio.${clave}`).toBe(true)
    }
  }
})

it('muestra el título "Web Agent" y navega a /playground al pulsar "Start"', async () => {
  mocked.mockImplementation(async (ruta: string) => {
    if (ruta === '/api/labcron/instalacion') return instalacion([], true)
    throw new Error(`inesperado ${ruta}`)
  })
  await mount()

  expect(container.textContent).toContain('Web Agent')
  expect(boton('Start')).toBeTruthy()
  await act(async () => boton('Start')!.click())
  await flush()
  expect(container.textContent).toContain('Playground')
})

it('ofrece el asistente de configuración hasta terminarlo o mientras no haya keys de proveedores', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  let faltan: string[] = []
  mocked.mockImplementation(async (ruta: string) => {
    if (ruta === '/api/labcron/instalacion') return instalacion(faltan, true)
    if (ruta === '/api/fallback/token-usage') return { totalBudget: 1000, totalUsed: 100, models: [] }
    throw new Error(`inesperado ${ruta}`)
  })
  localStorage.removeItem('labcron.setup.completed')
  await mount()
  expect(boton('Step-by-Step Setup')).toBeTruthy()
  expect(container.textContent).not.toContain('Monthly token budget')

  act(() => root.unmount())
  root = createRoot(container)
  localStorage.setItem('labcron.setup.completed', '1')
  await mount()
  expect(boton('Step-by-Step Setup')).toBeUndefined()
  expect(container.textContent).toContain('Monthly token budget')

  act(() => root.unmount())
  root = createRoot(container)
  faltan = ['keys-proveedores']
  await mount()
  expect(boton('Step-by-Step Setup')).toBeTruthy()
  localStorage.removeItem('labcron.setup.completed')
})
