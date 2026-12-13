// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { ChatAgente } from './chat-agente'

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