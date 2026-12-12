// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { PrioridadAgentes } from './prioridad-agentes'

it('reordena por flechas, teclado y puntero, y recarga el orden y los estados guardados', async () => {
  const inicial = ['codex', 'agy', 'opencode', 'gemini-cli', 'labcron', 'local']
  const nombreRouter = 'Labcron LLM Router'
  const nombreLocal = 'Local model'
  let persistida = { agentes: inicial.map(id => ({ id, activo: id !== 'local' })) }
  const guardar = vi.fn().mockReturnValueOnce(false).mockReturnValue(true)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/labcron/orquestador-modelos/')) return Response.json({ modelos: [] })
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
  const interruptor = (nombre: string) => container.querySelector<HTMLElement>(`[role="switch"][aria-label="${nombre}"]`)!
  const orden = () => [...container.querySelectorAll('[role="switch"]')].map(el => el.getAttribute('aria-label'))
  const estado = () => container.querySelector('section > div:last-child [role="status"]')?.textContent

  try {
    montar()
    await esperar(() => expect(orden()).toEqual(['codex', 'agy', 'opencode', 'gemini-cli', nombreRouter, nombreLocal]))
    const filaRouter = interruptor(nombreRouter).closest('li')
    expect(filaRouter?.textContent).toContain(nombreRouter)
    expect(filaRouter?.querySelector('code')?.textContent).toBe('labcron')
    expect(boton(`Move up ${nombreRouter}`)).toBeDefined()
    expect(boton(`Move down ${nombreRouter}`)).toBeDefined()
    const filaLocal = interruptor(nombreLocal).closest('li')
    expect(filaLocal?.textContent).toContain(nombreLocal)
    expect(filaLocal?.querySelector('code')?.textContent).toBe('local')
    expect(interruptor(nombreLocal).getAttribute('aria-checked')).toBe('false')
    expect(boton('Save').disabled).toBe(true)
    act(() => boton('Move up agy').click())
    expect(orden()).toEqual(['agy', 'codex', 'opencode', 'gemini-cli', nombreRouter, nombreLocal])

    container.querySelectorAll('li').forEach(fila => {
      vi.spyOn(fila, 'getBoundingClientRect').mockImplementation(() =>
        new DOMRect(0, [...container.querySelectorAll('li')].indexOf(fila) * 48, 320, 48))
    })
    const labcron = boton(`Drag to reorder ${nombreRouter}`)
    const tecla = (code: string) => act(() => {
      labcron.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code }))
    })
    act(() => labcron.focus())
    tecla('Space')
    await esperar(() => expect(labcron.getAttribute('aria-pressed')).toBe('true'))
    tecla('ArrowUp')
    tecla('Space')
    expect(orden()).toEqual(['agy', 'codex', 'opencode', nombreRouter, 'gemini-cli', nombreLocal])

    const puntero = (target: EventTarget, type: string, clientY: number) => act(() => {
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, isPrimary: true, clientX: 30, clientY }))
    })
    puntero(boton('Drag to reorder gemini-cli'), 'pointerdown', 216)
    puntero(document, 'pointermove', 120)
    puntero(document, 'pointerup', 120)
    const esperado = ['agy', 'codex', 'gemini-cli', 'opencode', 'labcron', 'local']
    const nombresEsperados = ['agy', 'codex', 'gemini-cli', 'opencode', nombreRouter, nombreLocal]
    expect(orden()).toEqual(nombresEsperados)
    // dnd-kit suppresses the click immediately after a pointer drop.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)) })
    act(() => interruptor('codex').click())
    expect(interruptor('codex').getAttribute('aria-checked')).toBe('false')
    expect(estado()).toBe('Unsaved changes')

    act(() => boton('Save').click())
    await esperar(() => expect(estado()).toBe('Could not save agent priority.'))
    expect(orden()).toEqual(nombresEsperados)
    expect(interruptor('codex').getAttribute('aria-checked')).toBe('false')
    act(() => boton('Save').click())
    await esperar(() => expect(estado()).toBe('Agent priority saved.'))
    expect(guardar).toHaveBeenLastCalledWith({ agentes: esperado.map(id => ({ id, activo: id !== 'codex' && id !== 'local' })) })

    act(() => root.unmount())
    root = createRoot(container)
    montar()
    await esperar(() => expect(orden()).toEqual(nombresEsperados))
    expect(interruptor('codex').getAttribute('aria-checked')).toBe('false')
    expect(boton('Save').disabled).toBe(true)
  } finally {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})

it('guarda el modelo de un agente sin enviar el razonamiento de local', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const ids = ['codex', 'agy', 'opencode', 'gemini-cli', 'labcron', 'local']
  let persistida = {
    agentes: ids.map(id => ({
      id, activo: true, modelo: null, predeterminado: id === 'agy' ? 'gemini-4-hydrogen-medium' : null,
      ...(id === 'local' ? { razonamiento: 'low' } : {}),
    })),
  }
  const cuerpos: { agentes: { id: string; modelo?: string | null }[] }[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const prefijoModelos = '/api/labcron/orquestador-modelos/'
    if (url.startsWith(prefijoModelos)) {
      if (decodeURIComponent(url.slice(prefijoModelos.length)) !== 'agy') return Response.json({ modelos: [] })
      return Response.json({
        modelos: ['gemini-4-hydrogen-low', 'gemini-4-hydrogen-medium', 'gemini-4-hydrogen-high', 'gemini-4-hydrogen-xhigh'],
        razonamientos: { 'gemini-4-hydrogen': ['low', 'medium', 'high', 'xhigh'] },
      })
    }
    expect(url).toBe('/api/labcron/orquestador-prioridad')
    if (init?.method === 'PUT') {
      const datos = JSON.parse(String(init.body))
      cuerpos.push(datos)
      persistida = datos
    }
    return Response.json(persistida)
  }))
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const esperar = (comprobar: () => void) => vi.waitFor(async () => {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    comprobar()
  })
  const filaAgy = () => [...container.querySelectorAll('li')].find(li => li.textContent?.includes('agy'))!
  try {
    act(() => root.render(
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="en"><PrioridadAgentes /></I18nProvider>
      </QueryClientProvider>,
    ))
    await esperar(() => expect(filaAgy().textContent).toContain('Model: default (gemini-4-hydrogen-medium)'))
    const guardar = [...container.querySelectorAll('button')]
      .find(el => (el.getAttribute('aria-label') ?? el.textContent) === 'Save')!
    expect(container.textContent).not.toContain('Reasoning')
    expect(container.textContent).not.toContain('more thoughtful')
    expect(guardar.disabled).toBe(true)

    const selector = filaAgy().querySelector<HTMLSelectElement>('select')!
    await esperar(() => expect([...selector.options].map(opcion => opcion.value)).toContain('gemini-4-hydrogen'))
    act(() => {
      selector.value = 'gemini-4-hydrogen'
      selector.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await esperar(() => expect(filaAgy().textContent).toContain('Model: gemini-4-hydrogen · razonamiento medium'))
    const razonamiento = filaAgy().querySelector<HTMLSelectElement>('select[aria-label="Reasoning for agy"]')!
    act(() => {
      razonamiento.value = 'high'
      razonamiento.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await esperar(() => expect(filaAgy().textContent).toContain('Model: gemini-4-hydrogen · razonamiento high'))
    act(() => guardar.click())
    await esperar(() => expect(container.querySelector('section > div:last-child [role="status"]')?.textContent)
      .toBe('Agent priority saved.'))
    expect(cuerpos).toHaveLength(1)
    expect(cuerpos[0]).toEqual({
      agentes: ids.map(id => ({
        id, activo: true, modelo: id === 'agy' ? 'gemini-4-hydrogen-high' : null,
      })),
    })
  } finally {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})

it('tiene los textos del modelo en todos los idiomas', () => {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../i18n/locales')
  const files = readdirSync(dir).filter(file => file.endsWith('.json'))
  expect(files).toHaveLength(60)
  const keys = ['priorityModel', 'priorityModelDefault', 'priorityModelDefaultEmpty', 'priorityModelOther',
    'priorityModelMissing', 'priorityModelListError', 'priorityModelChoose']
  for (const file of files) {
    const dictionary = JSON.parse(readFileSync(path.join(dir, file), 'utf8'))
    for (const key of keys) expect(typeof dictionary.orquestador?.[key], `${file} ${key}`).toBe('string')
  }
})

it.each([
  { motor: null, texto: 'sin motor' },
  { motor: { nombre: 'llama.cpp', modelo: 'Qwen4 35B · Máxima calidad (UD-Q4_K_XL)' }, texto: 'con motor' },
])('muestra Modelo local en español $texto sin selector de modelo', async ({ motor }) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const ids = ['codex', 'agy', 'opencode', 'gemini-cli', 'labcron', 'local']
  const guardado = 'strata/qwen4-35b-a3b-balanced'
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const prefijoModelos = '/api/labcron/orquestador-modelos/'
    if (url.startsWith(prefijoModelos)) {
      if (decodeURIComponent(url.slice(prefijoModelos.length)) === 'local') {
        return Response.json({ modelos: ['local/auto', 'llamacpp/org/repo:Q4_K_M'] })
      }
      return Response.json({ modelos: [] })
    }
    expect(url).toBe('/api/labcron/orquestador-prioridad')
    return Response.json({
      agentes: ids.map(id => ({
        id,
        activo: true,
        modelo: id === 'local' ? guardado : null,
        predeterminado: id === 'local' ? 'local/auto' : null,
        ...(id === 'local' ? { razonamiento: 'low', motor } : {}),
      })),
    })
  }))

  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const esperar = (comprobar: () => void) => vi.waitFor(async () => {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    comprobar()
  })

  try {
    act(() => root.render(
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="es"><PrioridadAgentes /></I18nProvider>
      </QueryClientProvider>,
    ))
    // El diccionario en español se carga aparte: hasta entonces se ve el inglés.
    await esperar(() => {
      expect(container.querySelectorAll('li')).toHaveLength(6)
      expect(container.querySelectorAll('li')[5].textContent).toContain('Modelo local')
    })
    const filaLocal = container.querySelectorAll('li')[5]
    expect(filaLocal.querySelector('code')?.textContent).toBe('local')
    expect(filaLocal.textContent).not.toContain('Razonamiento')
    if (motor) {
      expect(filaLocal.textContent).toContain('Motor: llama.cpp · Qwen4 35B · Máxima calidad (UD-Q4_K_XL)')
    } else {
      expect(filaLocal.textContent).not.toContain('Motor:')
    }

    expect(filaLocal.querySelector('select')).toBeNull()
    expect(container.querySelectorAll('li')[0].querySelector('select')).not.toBeNull()
  } finally {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})

it('muestra y guarda modelo y razonamiento de cada CLI', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const ids = ['codex', 'agy', 'opencode', 'gemini-cli', 'labcron', 'local']
  const predeterminados: Record<string, string | null> = {
    codex: 'gpt-6.2-sol @high',
    agy: 'gemini-3.8-flash-medium',
    opencode: 'opencode/big-pickle',
    'gemini-cli': null,
    labcron: null,
    local: null,
  }
  const listas: Record<string, { modelos: string[]; razonamientos?: Record<string, string[]>; predeterminadoCli?: string }> = {
    codex: {
      modelos: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra'],
      razonamientos: {
        'gpt-6.3-astra': ['low', 'medium', 'high'],
        'gpt-6.2-sol': ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
        'gpt-6.1-terra': ['low', 'medium', 'high', 'max'],
      },
      predeterminadoCli: 'gpt-6.2-sol',
    },
    agy: {
      modelos: ['gemini-4-hydrogen-high', 'gemini-4-hydrogen-xhigh', 'gemini-4-hydrogen-medium', 'gemini-4-hydrogen-low'],
      razonamientos: { 'gemini-4-hydrogen': ['high', 'xhigh', 'medium', 'low'] },
    },
    opencode: {
      modelos: ['opencode/big-pickle', 'opencode/deepseek-v4.1-flash-free'],
      razonamientos: { 'opencode/deepseek-v4.1-flash-free': ['low', 'high', 'max'] },
    },
    'gemini-cli': { modelos: [] },
    labcron: { modelos: ['labcron/auto', 'labcron/auto:balanced'] },
  }
  let persistida = {
    agentes: ids.map(id => ({
      id, activo: true,
      modelo: id === 'codex' ? 'gpt-6.1-terra@max' : null,
      predeterminado: predeterminados[id],
      ...(id === 'local' ? { razonamiento: 'low' } : {}),
    })),
  }
  const cuerpos: { agentes: { id: string; modelo?: string | null }[] }[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const prefijoModelos = '/api/labcron/orquestador-modelos/'
    if (url.startsWith(prefijoModelos)) {
      const id = decodeURIComponent(url.slice(prefijoModelos.length))
      return Response.json(listas[id] ?? { modelos: [] })
    }
    expect(url).toBe('/api/labcron/orquestador-prioridad')
    if (init?.method === 'PUT') {
      const datos = JSON.parse(String(init.body))
      cuerpos.push(datos)
      persistida = {
        agentes: datos.agentes.map((agente: { id: string; activo: boolean; modelo?: string | null }) => ({
          id: agente.id, activo: agente.activo, modelo: agente.modelo ?? null, predeterminado: predeterminados[agente.id],
          ...(agente.id === 'local' ? { razonamiento: 'low' } : {}),
        })),
      }
    }
    return Response.json(persistida)
  }))
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const esperar = (comprobar: () => void) => vi.waitFor(async () => {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    comprobar()
  })
  const fila = (id: string) => [...container.querySelectorAll('li')].find(li => li.textContent?.includes(id))!
  const selectModelo = (id: string) => fila(id).querySelector<HTMLSelectElement>('select')!
  const selectRazonamiento = (id: string) => fila(id).querySelector<HTMLSelectElement>('select[aria-label^="Reasoning for"]')
  const cambiar = (select: HTMLSelectElement, valor: string) => act(() => {
    select.value = valor
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  const botonGuardar = () => [...container.querySelectorAll('button')]
    .find(el => (el.getAttribute('aria-label') ?? el.textContent) === 'Save')!
  const guardar = async () => {
    const previos = cuerpos.length
    act(() => botonGuardar().click())
    await esperar(() => expect(cuerpos.length).toBe(previos + 1))
  }
  const modeloGuardado = (id: string) => cuerpos.at(-1)!.agentes.find(agente => agente.id === id)?.modelo ?? null

  try {
    act(() => root.render(
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="en"><PrioridadAgentes /></I18nProvider>
      </QueryClientProvider>,
    ))

    // codex: un valor guardado con esfuerzo llena ambos selectores.
    await esperar(() => expect(selectRazonamiento('codex')?.value).toBe('max'))
    expect(selectModelo('codex').value).toBe('gpt-6.1-terra')
    expect(fila('codex').textContent).toContain('Model: gpt-6.1-terra · razonamiento max')

    // codex: modelo + esfuerzo guarda gpt-6.2-sol@xhigh.
    cambiar(selectModelo('codex'), 'gpt-6.2-sol')
    cambiar(selectRazonamiento('codex')!, 'xhigh')
    await esperar(() => expect(fila('codex').textContent).toContain('Model: gpt-6.2-sol · razonamiento xhigh'))
    await guardar()
    expect(modeloGuardado('codex')).toBe('gpt-6.2-sol@xhigh')

    // codex: solo esfuerzo guarda @xhigh.
    cambiar(selectModelo('codex'), '__predeterminado__')
    await esperar(() => expect(selectRazonamiento('codex')!.value).toBe('xhigh'))
    await guardar()
    expect(modeloGuardado('codex')).toBe('@xhigh')

    // codex: predeterminado en ambos guarda null.
    cambiar(selectRazonamiento('codex')!, '__predeterminado__')
    await guardar()
    expect(modeloGuardado('codex')).toBeNull()

    // agy: familia + esfuerzo guarda gemini-4-hydrogen-xhigh.
    cambiar(selectModelo('agy'), 'gemini-4-hydrogen')
    await esperar(() => expect(selectRazonamiento('agy')).not.toBeNull())
    cambiar(selectRazonamiento('agy')!, 'xhigh')
    await esperar(() => expect(fila('agy').textContent).toContain('Model: gemini-4-hydrogen · razonamiento xhigh'))
    await guardar()
    expect(modeloGuardado('agy')).toBe('gemini-4-hydrogen-xhigh')

    // opencode: big-pickle no admite razonamiento.
    cambiar(selectModelo('opencode'), 'opencode/big-pickle')
    await esperar(() => expect(selectModelo('opencode').value).toBe('opencode/big-pickle'))
    expect(selectRazonamiento('opencode')).toBeNull()

    // opencode: deepseek + high guarda opencode/deepseek-v4.1-flash-free@high.
    cambiar(selectModelo('opencode'), 'opencode/deepseek-v4.1-flash-free')
    await esperar(() => expect(selectRazonamiento('opencode')).not.toBeNull())
    cambiar(selectRazonamiento('opencode')!, 'high')
    await guardar()
    expect(modeloGuardado('opencode')).toBe('opencode/deepseek-v4.1-flash-free@high')

    // gemini-cli: aviso sin selector de razonamiento.
    expect(fila('gemini-cli').textContent).toContain("This CLI can't choose the reasoning")
    expect(selectRazonamiento('gemini-cli')).toBeNull()
  } finally {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})
