// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { ChatAgente } from './chat-agente'
import { queHace, tokensCortos } from './chat-agente-helpers'

HTMLElement.prototype.scrollIntoView = vi.fn()

function montar() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  act(() => root.render(
    <QueryClientProvider client={client}><I18nProvider initialLocale="en">{<ChatAgente />}</I18nProvider></QueryClientProvider>,
  ))
  const esperar = (comprobar: () => void) => vi.waitFor(async () => {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    comprobar()
  })
  const cerrar = () => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals() }
  return { container, esperar, cerrar }
}

it('muestra la opción deshabilitada de ChatGPT (your account, Codex) — not signed in con el proyecto demo', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/api/labcron/agente/motores')) {
      return Response.json({
        motores: [
          { id: 'claude', disponible: true },
          { id: 'codex', disponible: false, motivo: 'sin-sesion' },
          { id: 'router', disponible: true, modelos: [{ id: 'gpt-6.2-sol', nombre: 'GPT Sol' }] }
        ],
        proyectos: ['C:/p/demo']
      })
    }
    if (url.includes('/api/labcron/agente/conversaciones')) {
      return Response.json({ conversaciones: [] })
    }
    if (url.includes('/api/labcron/limites')) {
      return Response.json({
        claude: { disponible: false },
        codex: { disponible: false }
      })
    }
    if (url.includes('/agente/tareas')) {
      return Response.json({ tareas: [{ clave: 'r-T9', repo: 'r', id: 'T9', agente: 'agy', modelo: 'm', estado: 'corriendo', seg: 61, tokens: null, ultimo: 'Trabajando' }] })
    }
    return Response.json({})
  }))
  const { container, esperar, cerrar } = montar()
  try {
    await esperar(() => {
      expect(container.textContent).toContain('ChatGPT (your account, Codex) — not signed in')
      expect(container.textContent).toContain('demo')
      expect(container.textContent).toContain('T9')
      expect(container.textContent).toContain('working')
    })
  } finally { cerrar() }
})

it('muestra el texto de agent.onlyLocal en inglés cuando /agente/motores responde 403', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => {
    return Response.json({ error: { message: 'x' } }, { status: 403 })
  }))
  const { container, esperar, cerrar } = montar()
  try {
    await esperar(() => {
      expect(container.textContent).toContain('The Labcron agent can only be used on the same computer where Labcron runs.')
    })
  } finally { cerrar() }
})

it('ofrece seguir con otra cuenta cuando se acabó la cuota', async () => {
  const conversacion = { id: 'c1', titulo: 'Login', motor: 'claude', cwd: 'C:/p/demo', actualizada: '2026-12-13T00:00:00Z', enCurso: false }
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/agente/motores')) {
      return Response.json({
        motores: [{ id: 'claude', disponible: true }, { id: 'codex', disponible: false, motivo: 'sin-sesion' },
          { id: 'router', disponible: true, modelos: [{ id: 'gpt-6.2-sol', nombre: 'GPT Sol' }] }],
        proyectos: ['C:/p/demo'],
      })
    }
    if (url.includes('/agente/conversaciones/c1')) {
      return Response.json({ ...conversacion, mensajes: [
        { rol: 'usuario', texto: 'hola', pasos: [], fecha: '' },
        { rol: 'agente', texto: '', pasos: [], fecha: '', error: 'usage limit', sinCuota: true },
      ] })
    }
    if (url.includes('/agente/conversaciones')) return Response.json({ conversaciones: [conversacion] })
    if (url.includes('/agente/tareas')) return Response.json({ tareas: [] })
    if (url.includes('/limites')) return Response.json({ claude: { disponible: false }, codex: { disponible: false } })
    return Response.json({})
  }))
  const { container, esperar, cerrar } = montar()
  try {
    let login: HTMLButtonElement | undefined
    await esperar(() => {
      login = [...container.querySelectorAll('button')].find(b => b.textContent === 'Login')
      expect(login).toBeTruthy()
    })
    act(() => login!.click())
    await esperar(() => {
      expect(container.textContent).toContain('Claude (your account) ran out of quota.')
      expect([...container.querySelectorAll('button')].some(b => b.textContent === 'GPT Sol')).toBe(true)
    })
  } finally { cerrar() }
})

it('muestra archivos adjuntos y resultados del agente', async () => {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }))
  const conversacion = { id: 'c1', titulo: 'Test', motor: 'claude', cwd: 'C:/p/demo', actualizada: '2026-12-13T00:00:00Z', enCurso: false, mensajes: [
    { rol: 'usuario', texto: 'haz la portada', pasos: [], fecha: '', adjuntos: ['C:/datos/adjuntos/171-pin.png'] },
    { rol: 'agente', texto: 'Lista.', pasos: [], fecha: '', archivos: ['C:/p/demo/portada.png'] },
  ]}
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/agente/motores')) {
      return Response.json({
        motores: [{ id: 'claude', disponible: true }],
        proyectos: ['C:/p/demo'],
      })
    }
    if (url.includes('/agente/conversaciones/c1')) {
      return Response.json(conversacion)
    }
    if (url.includes('/agente/conversaciones')) {
      return Response.json({ conversaciones: [conversacion] })
    }
    if (url.includes('/agente/tareas')) return Response.json({ tareas: [] })
    if (url.includes('/agente/skills')) {
      return Response.json({ skills: [{ nombre: 'disenar-posts', descripcion: 'Posts' }] })
    }
    if (url.includes('/agente/archivo')) {
      return new Response(new Blob(['x'], { type: 'image/png' }))
    }
    if (url.includes('/limites')) return Response.json({ claude: { disponible: false }, codex: { disponible: false } })
    return Response.json({})
  }))
  const { container, esperar, cerrar } = montar()
  try {
    await esperar(() => {
      const btn = [...container.querySelectorAll('button')].find(b => b.textContent === 'Test')
      expect(btn).toBeTruthy()
      act(() => (btn as HTMLButtonElement).click())
    })
    await esperar(() => {
      expect(container.textContent).toContain('pin.png')
      const img = document.querySelector('img[alt="portada.png"]')
      expect(img).toBeTruthy()
    })
  } finally { cerrar() }
})

it('agrupa las conversaciones por proyecto y muestra las reglas del proyecto', async () => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/agente/motores')) {
      return Response.json({ motores: [{ id: 'claude', disponible: true }], proyectos: ['C:/p/demo', 'C:/p/web'] })
    }
    if (url.includes('/agente/reglas')) return Response.json({ autoAprobar: ['Read'], bloquear: ['git push --force'] })
    if (url.includes('/agente/conversaciones')) {
      return Response.json({ conversaciones: [
        { id: 'c1', titulo: 'Login', motor: 'claude', cwd: 'C:/p/demo', actualizada: '2026-12-13T00:00:00Z', enCurso: true },
        { id: 'c2', titulo: 'Portada', motor: 'codex', cwd: 'C:/p/web', actualizada: '2026-12-12T00:00:00Z', enCurso: false },
      ] })
    }
    if (url.includes('/agente/tareas')) return Response.json({ tareas: [] })
    if (url.includes('/agente/skills')) return Response.json({ skills: [] })
    if (url.includes('/limites')) return Response.json({ claude: { disponible: false }, codex: { disponible: false } })
    return Response.json({})
  }))
  const { container, esperar, cerrar } = montar()
  try {
    await esperar(() => {
      const encabezados = [...container.querySelectorAll('aside p')].map(p => p.textContent)
      expect(encabezados).toEqual(expect.arrayContaining(['demo', 'web']))
    })
    const reglas = [...container.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === 'Project rules')!
    act(() => reglas.click())
    await esperar(() => {
      const read = [...container.querySelectorAll('label')].find(l => l.textContent === 'Read')?.querySelector('input')
      expect(read?.checked).toBe(true)
      expect((container.querySelector('textarea[placeholder^="git push"]') as HTMLTextAreaElement | null)?.value).toContain('git push --force')
    })
  } finally { cerrar() }
})

it('queHace dice qué agente trabaja o el último paso', () => {
  expect(queHace([{ id: '1', nombre: 'Bash', detalle: 'bash ~/.claude/skills/orquestar-agentes/scripts/lanzar.sh labcron T189 -' }])).toEqual({ agente: 'labcron', tarea: 'T189' })
  expect(queHace([{ id: '1', nombre: 'Bash', detalle: 'npm test', salida: 'ok' }, { id: '2', nombre: 'Read', detalle: 'a.ts' }])).toEqual({ paso: 'Read: a.ts' })
  expect(queHace([{ id: '1', nombre: 'Bash', detalle: 'ls', salida: '' }])).toBeNull()
})

it('tokensCortos abrevia', () => {
  expect(tokensCortos(10772118, 'en')).toBe('10.8M')
  expect(tokensCortos(60400, 'en')).toBe('60.4K')
})

it('muestra la opción Free Claude (Labcron) cuando el motor labcron está disponible', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/api/labcron/agente/motores')) {
      return Response.json({
        motores: [
          { id: 'claude', disponible: true },
          { id: 'labcron', disponible: true }
        ],
        proyectos: ['C:/p/demo']
      })
    }
    if (url.includes('/api/labcron/agente/conversaciones')) {
      return Response.json({ conversaciones: [] })
    }
    if (url.includes('/api/labcron/limites')) {
      return Response.json({ claude: { disponible: false }, codex: { disponible: false } })
    }
    if (url.includes('/agente/tareas')) {
      return Response.json({ tareas: [] })
    }
    if (url.includes('/agente/reglas')) {
      return Response.json({ autoAprobar: [], bloquear: [] })
    }
    return Response.json({})
  }))
  const { container, esperar, cerrar } = montar()
  try {
    await esperar(() => {
      expect(container.textContent).toContain('Free Claude (Labcron)')
    })
  } finally { cerrar() }
})

it('el selector de proyecto ofrece «Sin proyecto», agregar y crear', async () => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/agente/motores')) {
      return Response.json({ motores: [{ id: 'claude', disponible: true }], proyectos: ['C:/p/demo'], sinProyecto: 'C:/Users/u/.labcron/consultas' })
    }
    if (url.includes('/agente/conversaciones')) return Response.json({ conversaciones: [] })
    if (url.includes('/agente/tareas')) return Response.json({ tareas: [] })
    if (url.includes('/agente/skills')) return Response.json({ skills: [] })
    if (url.includes('/limites')) return Response.json({ claude: { disponible: false }, codex: { disponible: false } })
    return Response.json({})
  }))
  const { container, esperar, cerrar } = montar()
  try {
    let selector: HTMLSelectElement | undefined
    await esperar(() => {
      selector = container.querySelector('select[aria-label="Project"]') as HTMLSelectElement
      expect([...selector.options].map(o => o.textContent)).toEqual(['No project (loose tasks)', 'demo', '➕ Add folder…', '✨ Create new project…'])
      expect(selector.value).toBe('C:/Users/u/.labcron/consultas')
    })
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
      set.call(selector, '__crear__')
      selector!.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await esperar(() => expect(container.querySelector('input[placeholder="Project name"]')).not.toBeNull())
  } finally { cerrar() }
})
