// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { DESCARTADAS, InicioActualizaciones } from './inicio-actualizaciones'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))
// La espera del reinicio no se prueba aquí: el índice nunca responde.
vi.mock('@/lib/new-build', () => ({
  loadedEntryScript: () => 'assets/index-a.js',
  fetchLatestIndex: () => new Promise(() => {}),
  isNewBuild: () => false,
}))

const mocked = vi.mocked(apiFetch)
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
  localStorage.clear()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

async function flush() {
  for (let i = 0; i < 8; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) })
}

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  act(() => root.render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale="en">
        <InicioActualizaciones />
      </I18nProvider>
    </QueryClientProvider>,
  ))
  await flush()
}

function respuestas({ aplicar, codex, router }: { aplicar: boolean; codex: boolean; router: boolean }) {
  mocked.mockImplementation(async (ruta: string) => {
    if (ruta.startsWith('/api/labcron/actualizaciones/plan')) return { planes: [] }
    if (ruta.startsWith('/api/labcron/actualizaciones/recibos')) return { recibos: [] }
    if (ruta.startsWith('/api/labcron/actualizaciones?') || ruta === '/api/labcron/actualizaciones') {
      return { items: [{ id: 'codex', actual: '0.173.0', nueva: '0.174.0', hay: codex }], aplicar }
    }
    if (ruta === '/api/update/check') {
      return router
        ? { status: 'available', localSha: 'a'.repeat(40), remoteSha: 'b'.repeat(40) }
        : { status: 'current', localSha: 'a'.repeat(40) }
    }
    if (ruta === '/api/labcron/actualizaciones/aplicar' || ruta === '/api/update/apply') return { ok: true }
    throw new Error(`inesperado ${ruta}`)
  })
}

const boton = (texto: string) => [...document.body.querySelectorAll('button')]
  .find(b => b.textContent?.trim() === texto) as HTMLButtonElement | undefined

it('ofrece la versión nueva y "Not now" no vuelve a preguntar por lo mismo', async () => {
  respuestas({ aplicar: true, codex: true, router: false })
  await mount()

  expect(document.body.textContent).toContain('Updates available')
  expect(document.body.textContent).toContain('0.173.0 → 0.174.0')
  expect(container.textContent).toContain('1 to update')
  await act(async () => boton('Not now')!.click())
  await flush()
  expect(document.body.textContent).not.toContain('Updates available')
  expect(localStorage.getItem(DESCARTADAS)).toBe('codex@0.174.0')

  act(() => root.unmount())
  root = createRoot(container)
  await mount()
  expect(document.body.textContent).not.toContain('Updates available')
  expect(boton('See')).toBeTruthy()
})

it('con instalador, Update abre la actualización completa', async () => {
  respuestas({ aplicar: true, codex: true, router: true })
  await mount()

  expect(document.body.textContent).toContain('Labcron LLM (router)')
  expect(document.body.textContent).toContain('aaaaaaa → bbbbbbb')
  await act(async () => boton('Update')!.click())
  await flush()
  expect(mocked).toHaveBeenCalledWith('/api/labcron/actualizaciones/aplicar', { method: 'POST' })
  expect(mocked).not.toHaveBeenCalledWith('/api/update/apply', expect.anything())
  expect(document.body.textContent).toContain('A window opened that updates everything')
})

it('sin instalador y solo con el router nuevo, usa la actualización del router', async () => {
  respuestas({ aplicar: false, codex: false, router: true })
  await mount()

  await act(async () => boton('Update')!.click())
  await flush()
  expect(mocked).toHaveBeenCalledWith('/api/update/apply', { method: 'POST' })
  expect(mocked).not.toHaveBeenCalledWith('/api/labcron/actualizaciones/aplicar', expect.anything())
})

it('sin instalador y con otros programas, muestra los comandos', async () => {
  respuestas({ aplicar: false, codex: true, router: false })
  await mount()

  await act(async () => boton('Update')!.click())
  await flush()
  expect(document.body.textContent).toContain('npm i -g @openai/codex@latest')
  expect(mocked).not.toHaveBeenCalledWith('/api/update/apply', expect.anything())
})

it('sin nada nuevo no abre el diálogo y dice que todo está al día', async () => {
  respuestas({ aplicar: true, codex: false, router: false })
  await mount()

  expect(document.body.textContent).not.toContain('Updates available')
  expect(container.textContent).toContain('everything up to date')
})

it('muestra qué trae la actualización y cómo salió la última', async () => {
  mocked.mockImplementation(async (ruta: string) => {
    if (ruta.startsWith('/api/labcron/actualizaciones/plan')) {
      return { planes: [{ id: 'router', total: 2, recompila: true, dependencias: true, migraciones: false,
        cambios: [{ hash: 'abc1234', titulo: 'feat: algo nuevo' }, { hash: 'def5678', titulo: 'fix: un arreglo' }] }] }
    }
    if (ruta.startsWith('/api/labcron/actualizaciones/recibos')) {
      return { recibos: [{ inicio: '2026-12-12T09:00:00Z', fin: '2026-12-12T09:04:00Z', resultado: 'revertida',
        etapa: 'compilar', motivo: 'falló la compilación', desde: 'aaa1111', hasta: 'bbb2222' }] }
    }
    if (ruta.startsWith('/api/labcron/actualizaciones')) return { items: [], aplicar: true }
    if (ruta === '/api/update/check') return { status: 'available', localSha: 'a'.repeat(40), remoteSha: 'b'.repeat(40) }
    throw new Error(`inesperado ${ruta}`)
  })
  await mount()

  expect(container.textContent).toContain('Last update: failed while compiling; went back to the previous version')
  const texto = document.body.textContent ?? ''
  expect(texto).toContain('2 changes')
  expect(texto).toContain('abc1234 feat: algo nuevo')
  expect(texto).toContain('The router stops while it compiles')
  expect(texto).toContain('It brings new dependencies')
  expect(texto).not.toContain('It updates the database')
  expect(texto).toContain('If anything fails, Labcron goes back to the working version on its own.')
})

it('una actualización fallida muestra el motivo; una correcta no lo muestra', async () => {
  let recibo: object = { inicio: null, fin: '2026-12-12T09:04:00Z', resultado: 'fallida', etapa: 'descargar', motivo: 'no pude bajar la versión nueva' }
  mocked.mockImplementation(async (ruta: string) => {
    if (ruta.startsWith('/api/labcron/actualizaciones/recibos')) return { recibos: [recibo] }
    if (ruta.startsWith('/api/labcron/actualizaciones/plan')) return { planes: [] }
    if (ruta.startsWith('/api/labcron/actualizaciones')) return { items: [], aplicar: true }
    if (ruta === '/api/update/check') return { status: 'current', localSha: 'a'.repeat(40) }
    throw new Error(`inesperado ${ruta}`)
  })
  await mount()
  expect(container.textContent).toContain('Last update: failed while downloading')
  expect(container.textContent).toContain('— no pude bajar la versión nueva')
  act(() => root.unmount())
  root = createRoot(container)
  recibo = { inicio: null, fin: '2026-12-12T09:04:00Z', resultado: 'correcta', etapa: null, motivo: 'x' }
  await mount()
  expect(container.textContent).toContain('Last update: successful')
  expect(container.textContent).not.toContain('— x')
})
