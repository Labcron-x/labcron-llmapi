// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import App from '@/App'
import { copyText } from '@/lib/clipboard'

vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn().mockResolvedValue(true) }))

it('redirects to Profiles and saves the visible models in order with a copyable client configuration', async () => {
  const clientKey = `sk-cp-${'a'.repeat(44)}1234`
  const entries = [
    { modelDbId: 1, modelId: 'native', displayName: 'Native', platform: 'groq', priority: 1, enabled: false },
    { modelDbId: 2, modelId: 'relay', displayName: 'Relay', platform: 'custom', endpointScope: 'https://relay.example/v1', priority: 2, enabled: false },
    { modelDbId: 3, modelId: 'hidden', displayName: 'Other relay', platform: 'custom', endpointScope: 'https://relay.example/v2', priority: 3, enabled: false },
    { modelDbId: 4, modelId: 'anon', displayName: 'Anonymous', platform: 'kilo', priority: 4, enabled: false },
  ]
  let profile = { id: 2, name: 'programador', type: 'custom', routing_strategy: null as string | null }
  let hasProfile = false
  const defaultProfile = { id: 1, name: 'Default', type: 'default' }
  const save = vi.fn((ordered: { modelDbId: number; priority: number; enabled: boolean }[]) => {
    for (const row of ordered) Object.assign(entries.find(entry => entry.modelDbId === row.modelDbId)!, row)
    entries.sort((a, b) => a.priority - b.priority)
  })
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    if (path === '/api/auth/status') return Response.json({ authenticated: true, needsSetup: false })
    if (path === '/api/update/release') return Response.json({ disabled: true })
    if (path === '/api/settings/api-key') return Response.json({ apiKey: 'unified-fixture' })
    if (path === '/api/client-profiles') return Response.json([{ id: 7, name: 'Ada', enabled: true, maskedKey: 'sk-c...1234' }])
    if (path === '/api/keys') return Response.json([
      { id: 1, platform: 'groq', enabled: true, keyless: false },
      { id: 2, platform: 'custom', baseUrl: 'https://relay.example/v1/', enabled: true, keyless: false },
      { id: 3, platform: 'custom', baseUrl: 'https://relay.example/v2', enabled: false, keyless: false },
      { id: 4, platform: 'kilo', enabled: true, keyless: true },
    ])
    if (path === '/api/profiles' && init?.method === 'POST') {
      expect(body).toEqual({ name: 'programador', empty: true })
      hasProfile = true
      return Response.json(profile, { status: 201 })
    }
    if (path === '/api/profiles/2' && init?.method === 'PUT') {
      profile = { ...profile, ...body }
      return Response.json(profile)
    }
    if (path === '/api/profiles/2' && init?.method === 'DELETE') {
      hasProfile = false
      return Response.json({ success: true })
    }
    if (path === '/api/profiles') return Response.json(hasProfile ? [defaultProfile, profile] : [defaultProfile])
    if (path === '/api/fallback?profile=2') {
      if (init?.method === 'PUT') {
        save(body)
        return Response.json({ success: true })
      }
      return Response.json(entries)
    }
    if (path === '/api/fallback?profile=1') return Response.json([])
    if (path === '/api/model-config') return Response.json([
      { id: 'fixture', name: 'Provider catalog fixture', baseUrl: 'https://catalog.example/v1', pricingUrl: 'https://catalog.example', models: [] },
    ])
    if (path === '/api/model-config/performance') return Response.json([
      { platform: 'groq', modelId: 'native', keyId: 1, successes: 9, failures: 1, inputTokens: 9000, outputTokens: 900,
        latencies: [[300, 9]], price: { input: 1, output: 1 } },
      { platform: 'cerebras', modelId: 'other', keyId: 9, successes: 7, failures: 3, inputTokens: 7000, outputTokens: 700,
        latencies: [[50, 7]], price: { input: 1.2, output: 1.2 } },
    ])
    if (path === '/api/model-config/performance?from=2026-10-04&to=2026-10-04') return Response.json([])
    if (path === '/api/labcron/orquestador-perfil/claude') return Response.json({ perfilId: null })
    if (path === '/api/labcron/orquestador-perfil/codex') return Response.json({ perfilId: null })
    if (path === '/api/labcron/orquestador-perfil/claude' && init?.method === 'PUT') {
      return Response.json({ perfilId: body.perfilId })
    }
    if (path === '/api/labcron/orquestador-perfil/codex' && init?.method === 'PUT') {
      return Response.json({ perfilId: body.perfilId })
    }
    return Response.json({})
  })

  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('__SERVER_PORT__', '3001')
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('fetch', fetchMock)
  window.localStorage.setItem('freellmapi.locale', 'es')
  window.history.replaceState(null, '', '/config-modelos')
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
  const fill = (selector: string, value: string) => {
    const input = container.querySelector<HTMLInputElement>(selector)!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }

  try {
    act(() => root.render(<App />))
    await wait(() => {
      expect(window.location.pathname).toBe('/perfiles-modelos')
      expect(container.querySelector('h1')?.textContent).toBe('Perfiles de modelos')
      // Oculto del menú: la página solo se abre por su ruta o por los enlaces del asistente y de Fallback.
      expect(container.querySelector('nav a[href="/perfiles-modelos"]')).toBeNull()
      expect(button('Perfiles')?.getAttribute('aria-selected')).toBe('true')
    })
    fill('form input', 'programador')
    click('Crear')
    await wait(() => expect(container.querySelectorAll('li input[type="checkbox"]')).toHaveLength(2))
    expect(profile.routing_strategy).toBe('priority')
    expect(container.textContent).not.toMatch(/Other relay|Anonymous/)
    const inputs = [...container.querySelectorAll<HTMLInputElement>('li input[type="checkbox"]')]
    inputs.forEach((input, index) => {
      act(() => input.click())
      vi.spyOn(input.closest('li')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, index * 48, 320, 48))
    })
    const firstModel = () => container.querySelector('li input[type="checkbox"]')?.closest('li')?.textContent
    click('Subir Relay')
    expect(firstModel()).toMatch(/Relay.*Principal/)
    click('Bajar Relay')
    expect(firstModel()).toMatch(/Native.*Principal/)

    const handle = button('Arrastra para reordenar el modelo Relay')!
    const press = (code: string) => act(() => {
      handle.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code }))
    })
    act(() => handle.focus())
    press('Space')
    await wait(() => expect(handle.getAttribute('aria-pressed')).toBe('true'))
    press('ArrowUp')
    press('Space')
    expect(firstModel()).toMatch(/Relay.*Principal/)
    click('Bajar Relay')

    const pointer = (target: EventTarget, type: string, clientY: number) => act(() => {
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, isPrimary: true, clientX: 280, clientY }))
    })
    pointer(handle, 'pointerdown', 72)
    pointer(document, 'pointermove', 24)
    expect(inputs[0].closest('li')!.querySelector('span[aria-hidden="true"].top-0')).not.toBeNull()
    pointer(document, 'pointerup', 24)
    expect(firstModel()).toMatch(/Relay.*Principal/)

    // The pointer sensor suppresses the click generated immediately after a drop.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)) })
    click('Guardar cambios')
    await wait(() => {
      expect(button('Guardar cambios')?.disabled).toBe(true)
      expect(button('Descartar')).toBeUndefined()
    })
    expect(save).toHaveBeenCalledWith([
      { modelDbId: 2, priority: 1, enabled: true }, { modelDbId: 1, priority: 2, enabled: true },
    ])
    expect(firstModel()).toMatch(/Relay.*Principal/)

    await wait(() => expect(container.querySelector('option[value="7"]')).not.toBeNull())
    act(() => {
      const select = container.querySelector('select')!
      select.value = '7'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    fill('input[type="password"]', clientKey)
    click('Copiar')
    await wait(() => expect(JSON.parse(vi.mocked(copyText).mock.calls[0][0])).toEqual({
      base_url: expect.stringMatching(/\/v1$/), model: 'auto:programador', api_key: clientKey,
    }))
    expect(container.textContent).not.toContain(clientKey)

    click('Cambiar nombre')
    fill('input[value="programador"]', 'arquitecto')
    click('Guardar')
    await wait(() => expect(container.querySelector('pre')?.textContent).toContain('auto:arquitecto'))
    click('Eliminar')
    click('Confirmar')
    await wait(() => expect(button('arquitecto')).toBeUndefined())

    click('Perfiles')
    click('Rendimiento')
    const performance = container.querySelector('[role="tabpanel"][aria-label="Rendimiento"]')!
    const firstProvider = () => performance.querySelector('tbody tr')?.children[1]?.textContent
    await wait(() => expect(firstProvider()).toBe('groq'))
    fill('[aria-label="Rendimiento"] input[name="speed"]', '100')
    await wait(() => expect(firstProvider()).toBe('cerebras'))
    fill('[aria-label="Rendimiento"] input[type="date"][name="from"]', '2026-10-04')
    fill('[aria-label="Rendimiento"] input[type="date"][name="to"]', '2026-10-04')
    click('Aplicar')
    await wait(() => expect(performance.textContent).toContain('Aún no hay datos'))
  } finally {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})
