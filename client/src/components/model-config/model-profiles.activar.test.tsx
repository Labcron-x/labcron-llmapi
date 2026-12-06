// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import App from '@/App'

// Archivo propio: App guarda un QueryClient de módulo y la caché de la otra prueba contaminaría esta.
it('shows Activado/Desactivado per profile, activates with POST /active + PUT /routing, and locks reordering in Default', async () => {
  let activeProfileId: number | null = 2
  let strategy = 'priority'
  const calls: string[] = []
  const defaultProfile = { id: 1, name: 'Default', type: 'default', routing_strategy: null }
  const profileX = { id: 2, name: 'programador', type: 'custom', routing_strategy: null }
  const groqRows = [
    { modelDbId: 1, modelId: 'alpha', displayName: 'Alpha', platform: 'groq', priority: 1, enabled: true, keyCount: 1,
      capacidad: { puntaje: 0.8, nivel: 'potente', estimado: true } },
    { modelDbId: 2, modelId: 'beta', displayName: 'Beta', platform: 'groq', priority: 2, enabled: true, keyCount: 1 },
  ]
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    if (path === '/api/auth/status') return Response.json({ authenticated: true, needsSetup: false })
    if (path === '/api/update/release') return Response.json({ disabled: true })
    if (path === '/api/settings/api-key') return Response.json({ apiKey: 'unified-fixture' })
    if (path === '/api/keys') return Response.json([{ id: 1, platform: 'groq', enabled: true, keyless: false }])
    if (path === '/api/profiles') return Response.json([defaultProfile, profileX])
    if (path === '/api/profiles/active' && method === 'POST') {
      calls.push(`POST /api/profiles/active ${JSON.stringify(body)}`)
      activeProfileId = body.profileId
      return Response.json({ activeProfileId })
    }
    if (path === '/api/profiles/active') return Response.json({ activeProfileId })
    if (path === '/api/fallback/routing' && method === 'PUT') {
      calls.push(`PUT /api/fallback/routing ${JSON.stringify(body)}`)
      strategy = body.strategy
      return Response.json({ strategy })
    }
    if (path === '/api/fallback/routing') return Response.json({ strategy })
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
    })
  }
  const click = (label: string) => act(() => button(label)!.click())
  const row = (name: string) => [...container.querySelectorAll('li')].find(li => li.textContent?.includes(name))

  try {
    act(() => root.render(<App />))

    // With active profile X (id 2) and strategy 'priority', X is Activado, Default is Desactivado.
    await wait(() => {
      expect(row('Ranking')?.textContent).toContain('Desactivado')
      expect(row('programador')?.textContent).toContain('Activado')
    })

    // The editor initially shows Default (first in list): Activar perfil button + Ranking help box.
    await wait(() => expect(button('Activar perfil')).toBeDefined())
    expect(container.textContent).toContain('Cómo funciona el perfil Ranking')
    // No drag/reorder controls in Default (no grip, no up/down buttons).
    expect(container.querySelectorAll('button[aria-label^="Arrastra"], button[aria-label^="Subir"], button[aria-label^="Bajar"]')).toHaveLength(0)
    // Capacity badge shown when the row has capacidad.
    expect(container.textContent).toContain('Potente')
    expect(container.textContent).toContain('80 %')
    expect(container.textContent).toContain('estimado')

    // Switch to the activated profile (programador): shows Desactivar.
    click('programador')
    await wait(() => expect(button('Desactivar')).toBeDefined())

    // Click Desactivar: PUT /api/fallback/routing { strategy: 'labcron' }.
    click('Desactivar')
    await wait(() => {
      // After deactivation, strategy is 'labcron', so all profiles are Desactivado.
      expect(row('Ranking')?.textContent).toContain('Desactivado')
      expect(row('programador')?.textContent).toContain('Desactivado')
    })

    // Click Activar perfil on Default (id 1): POST /api/profiles/active then PUT /api/fallback/routing in order.
    click('Ranking')
    await wait(() => expect(button('Activar perfil')).toBeDefined())
    click('Activar perfil')
    await wait(() => {
      // The last two calls must be POST active then PUT routing.
      const lastTwo = calls.slice(-2)
      expect(lastTwo[0]).toBe('POST /api/profiles/active {"profileId":1}')
      expect(lastTwo[1]).toBe('PUT /api/fallback/routing {"strategy":"priority"}')
      // Now Default is Activado, programador is Desactivado.
      expect(row('Ranking')?.textContent).toContain('Activado')
      expect(row('programador')?.textContent).toContain('Desactivado')
    })
  } finally {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})
