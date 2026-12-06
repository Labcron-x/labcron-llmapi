// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import App from '@/App'

// Archivo propio: App guarda un QueryClient de módulo y la caché de otra prueba contaminaría esta.
it('runs the Default own-test from the button and shows progress until it finishes', async () => {
  let estado: Record<string, unknown> = { corriendo: false, total: 0, hechos: 0, errores: [] }
  let consultas = 0
  const calls: string[] = []
  const defaultProfile = { id: 1, name: 'Default', type: 'default', routing_strategy: null }
  const groqRows = [
    { modelDbId: 1, modelId: 'alpha', displayName: 'Alpha', platform: 'groq', priority: 1, enabled: true, keyCount: 1 },
  ]
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (path === '/api/auth/status') return Response.json({ authenticated: true, needsSetup: false })
    if (path === '/api/update/release') return Response.json({ disabled: true })
    if (path === '/api/settings/api-key') return Response.json({ apiKey: 'unified-fixture' })
    if (path === '/api/keys') return Response.json([{ id: 1, platform: 'groq', enabled: true, keyless: false }])
    if (path === '/api/profiles/default/evaluar' && method === 'POST') {
      calls.push('POST evaluar')
      estado = { corriendo: true, total: 2, hechos: 1, actual: 'Alpha', errores: [] }
      return Response.json({ aceptado: true }, { status: 202 })
    }
    if (path === '/api/profiles/default/evaluacion') {
      consultas++
      // The pass finishes after a couple of polls.
      if (estado.corriendo && consultas > 3) estado = { corriendo: false, total: 2, hechos: 2, errores: [], ultima: '2026-12-06T12:00:00Z' }
      return Response.json(estado)
    }
    if (path === '/api/profiles') return Response.json([defaultProfile])
    if (path === '/api/profiles/active') return Response.json({ activeProfileId: 1 })
    if (path === '/api/fallback/routing') return Response.json({ strategy: 'priority' })
    if (path === '/api/fallback?profile=1') return Response.json(groqRows)
    if (path === '/api/fallback?programador=2') return Response.json(groqRows)
    if (path === '/api/fallback?profile=2') return Response.json(groqRows)
    if (path === '/api/model-config/last-response') return Response.json({ lastResponse: null })
    if (path === '/api/labcron/orquestador-perfil/claude') return Response.json({ perfilId: null })
    if (path === '/api/labcron/orquestador-perfil/codex') return Response.json({ perfilId: null })
    if (path === '/api/model-config') return Response.json([])
    if (path === '/api/client-profiles') return Response.json([])
    return Response.json({})
  })

  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('__SERVER_PORT__', '3001')
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('fetch', fetchMock)
  window.localStorage.setItem('freellmapi.locale', 'es')
  window.history.replaceState(null, '', '/perfiles-modelos')
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const button = (label: string) => Array.from(container.querySelectorAll('button'))
    .find(node => (node.getAttribute('aria-label') ?? node.textContent?.trim()) === label)
  const wait = async (assertion: () => void) => {
    await vi.waitFor(async () => {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      assertion()
    }, { timeout: 10000, interval: 50 })
  }
  const click = (label: string) => act(() => button(label)!.click())

  try {
    act(() => root.render(<App />))
    await wait(() => expect(button('Evaluar modelos ahora')).toBeDefined())
    expect(container.textContent).toContain('Usa la cuota gratuita de tus proveedores')

    click('Evaluar modelos ahora')
    await wait(() => {
      expect(calls).toEqual(['POST evaluar'])
      expect(container.textContent).toContain('Evaluando 1 de 2 · Alpha')
      expect(button('Evaluar modelos ahora')).toBeUndefined()
    })

    // When the pass ends the button comes back.
    await vi.waitFor(async () => {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 100)) })
      expect(button('Evaluar modelos ahora')).toBeDefined()
    }, { timeout: 15000, interval: 200 })
    expect(container.textContent).not.toContain('Evaluando')
  } finally {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
}, 30000)
