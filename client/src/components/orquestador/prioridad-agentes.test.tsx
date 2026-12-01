// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { PrioridadAgentes } from './prioridad-agentes'

it('reordena por flechas, teclado y puntero, y recarga el orden y los estados guardados', async () => {
  const inicial = ['codex', 'agy', 'opencode', 'gemini-cli', 'labcron']
  let persistida = { agentes: inicial.map(id => ({ id, activo: true })) }
  const guardar = vi.fn().mockReturnValueOnce(false).mockReturnValue(true)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    expect(url).toBe('/api/labcron/orquestador-prioridad')
    if (init?.method === 'PUT') {
      const datos = JSON.parse(String(init.body))
      if (!guardar(datos)) return Response.json({}, { status: 500 })
      persistida = datos
    }
    return Response.json(persistida)
  }))

  const container = document.body.appendChild(document.createElement('div'))
  let root = createRoot(container)
  const montar = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    act(() => root.render(
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="en"><PrioridadAgentes /></I18nProvider>
      </QueryClientProvider>,
    ))
  }
  const esperar = (comprobar: () => void) => vi.waitFor(async () => {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    comprobar()
  })
  const boton = (nombre: string) => [...container.querySelectorAll('button')]
    .find(el => (el.getAttribute('aria-label') ?? el.textContent) === nombre)!
  const interruptor = (id: string) => container.querySelector<HTMLElement>(`[role="switch"][aria-label="${id}"]`)!
  const orden = () => [...container.querySelectorAll('[role="switch"]')].map(el => el.getAttribute('aria-label'))
  const estado = () => container.querySelector('section > div:last-child [role="status"]')?.textContent

  try {
    montar()
    await esperar(() => expect(orden()).toEqual(inicial))
    expect(boton('Save').disabled).toBe(true)
    act(() => boton('Move up agy').click())
    expect(orden()).toEqual(['agy', 'codex', 'opencode', 'gemini-cli', 'labcron'])

    container.querySelectorAll('li').forEach(fila => {
      vi.spyOn(fila, 'getBoundingClientRect').mockImplementation(() =>
        new DOMRect(0, [...container.querySelectorAll('li')].indexOf(fila) * 48, 320, 48))
    })
    const labcron = boton('Drag to reorder labcron')
    const tecla = (code: string) => act(() => {
      labcron.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code }))
    })
    act(() => labcron.focus())
    tecla('Space')
    await esperar(() => expect(labcron.getAttribute('aria-pressed')).toBe('true'))
    tecla('ArrowUp')
    tecla('Space')
    expect(orden()).toEqual(['agy', 'codex', 'opencode', 'labcron', 'gemini-cli'])

    const puntero = (target: EventTarget, type: string, clientY: number) => act(() => {
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, isPrimary: true, clientX: 30, clientY }))
    })
    puntero(boton('Drag to reorder gemini-cli'), 'pointerdown', 216)
    puntero(document, 'pointermove', 120)
    puntero(document, 'pointerup', 120)
    const esperado = ['agy', 'codex', 'gemini-cli', 'opencode', 'labcron']
    expect(orden()).toEqual(esperado)
    // dnd-kit suppresses the click immediately after a pointer drop.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)) })
    act(() => interruptor('codex').click())
    expect(interruptor('codex').getAttribute('aria-checked')).toBe('false')
    expect(estado()).toBe('Unsaved changes')

    act(() => boton('Save').click())
    await esperar(() => expect(estado()).toBe('Could not save agent priority.'))
    expect(orden()).toEqual(esperado)
    expect(interruptor('codex').getAttribute('aria-checked')).toBe('false')
    act(() => boton('Save').click())
    await esperar(() => expect(estado()).toBe('Agent priority saved.'))
    expect(guardar).toHaveBeenLastCalledWith({ agentes: esperado.map(id => ({ id, activo: id !== 'codex' })) })

    act(() => root.unmount())
    root = createRoot(container)
    montar()
    await esperar(() => expect(orden()).toEqual(esperado))
    expect(interruptor('codex').getAttribute('aria-checked')).toBe('false')
    expect(boton('Save').disabled).toBe(true)
  } finally {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})
