// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { AgentesSinCuota, RevisionSistema } from './salud-orquestador'

function montar(nodo: React.ReactNode) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  act(() => root.render(
    <QueryClientProvider client={client}><I18nProvider initialLocale="en">{nodo}</I18nProvider></QueryClientProvider>,
  ))
  const esperar = (comprobar: () => void) => vi.waitFor(async () => {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    comprobar()
  })
  const boton = (nombre: string) => [...container.querySelectorAll('button')]
    .find(el => (el.getAttribute('aria-label') ?? el.textContent) === nombre)!
  const cerrar = () => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals() }
  return { container, esperar, boton, cerrar }
}

it('muestra los agentes sin cuota con la hora de vuelta y quita la marca', async () => {
  let agotados = [{ agente: 'agy', hasta: Date.now() + (3 * 60 + 12) * 60_000 }, { agente: 'labcron', hasta: Date.now() + 25 * 60_000 }]
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') {
      const agente = url.split('/').pop()!
      expect(url).toBe(`/api/labcron/orquestador-agotados/${encodeURIComponent(agente)}`)
      agotados = agotados.filter(a => a.agente !== agente)
    } else expect(url).toBe('/api/labcron/orquestador-agotados')
    return Response.json({ agotados })
  })
  vi.stubGlobal('fetch', fetch)
  const { container, esperar, boton, cerrar } = montar(<AgentesSinCuota />)
  try {
    await esperar(() => expect(container.querySelectorAll('li')).toHaveLength(2))
    expect(container.textContent).toMatch(/agyBack in 3 h 1[12] min/)
    expect(container.textContent).toMatch(/Labcron LLM RouterBack in 2[45] min/)
    act(() => boton('Clear mark agy').click())
    await esperar(() => expect(container.querySelectorAll('li')).toHaveLength(1))
    expect(fetch).toHaveBeenCalledWith('/api/labcron/orquestador-agotados/agy', expect.objectContaining({ method: 'DELETE' }))
    act(() => boton('Clear mark Labcron LLM Router').click())
    await esperar(() => expect(container.textContent).toContain('All agents have quota.'))
  } finally { cerrar() }
})

it('muestra la revisión, arregla lo seguro y avisa si la skill es vieja', async () => {
  const antes = { disponible: true, filas: [
    { estado: 'ok', nombre: 'Configuración', detalle: '/c/x/config', arreglable: false },
    { estado: 'aviso', nombre: 'Copia T1', detalle: 'ya integrada, sigue en disco', arreglable: true },
    { estado: 'falla', nombre: 'Router compilado', detalle: 'compilado abc ≠ código def', arreglable: false },
  ] }
  const despues = { disponible: true, filas: [
    { estado: 'ok', nombre: 'Configuración', detalle: '/c/x/config', arreglable: false },
    { estado: 'ok', nombre: 'Copia T1', detalle: 'arreglado: ya integrada, sigue en disco', arreglable: false },
  ] }
  let respuesta: unknown = antes
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/labcron/orquestador-revision/arreglar') {
      expect(init?.method).toBe('POST')
      return Response.json(despues)
    }
    if (url === '/api/labcron/orquestador-agotados') return Response.json({ agotados: [] })
    expect(url).toBe('/api/labcron/orquestador-revision')
    return Response.json(respuesta)
  }))
  const { container, esperar, boton, cerrar } = montar(<RevisionSistema />)
  try {
    await esperar(() => expect(container.querySelectorAll('li')).toHaveLength(3))
    expect(container.textContent).toContain('Failures: 1')
    expect(container.textContent).toContain('Can be fixed')
    expect(boton('Fix').disabled).toBe(false)
    act(() => boton('Fix').click())
    await esperar(() => expect(container.textContent).toContain('No failures.'))
    expect(container.querySelectorAll('li')).toHaveLength(2)
    expect(boton('Fix').disabled).toBe(true)
    respuesta = { disponible: false, filas: [] }
    act(() => boton('Check again').click())
    await esperar(() => expect(container.textContent).toContain('The check needs the latest orchestrator version'))
  } finally { cerrar() }
})