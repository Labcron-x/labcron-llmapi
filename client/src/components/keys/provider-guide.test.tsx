// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { ProviderGuide } from './provider-guide'

it('lists Top 10 Free and Free in order, ranks by analytics and supports custom paid providers', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString()
    if (url.includes('/api/analytics/by-platform')) {
      return Response.json([
        { providerId: 'google', requests: 12, successRate: 98, avgTokensPerSecond: 45, avgLatencyMs: 300 },
        { providerId: 'custom:https://api.anthropic.com/v1', requests: 10, successRate: 99, avgTokensPerSecond: null, avgLatencyMs: 250 },
      ])
    }
    return Response.json([
      { id: 1, platform: 'google', label: 'Gemini', status: 'healthy', enabled: true },
      { id: 2, platform: 'custom', label: 'Claude', status: 'healthy', enabled: true },
    ])
  }))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  try {
    await act(async () => root.render(
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="es"><ProviderGuide /></I18nProvider>
      </QueryClientProvider>,
    ))
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)) })

    const row = (name: string) => [...container.querySelectorAll('tr')].find(tr => tr.textContent?.includes(name))!
    const buttons = () => [...container.querySelectorAll('button')].map(b => b.textContent)
    const groups = () => [...container.querySelectorAll('span.uppercase')].map(el => el.textContent)
    for (const name of ['Mistral', 'NVIDIA', 'Gemini (Google AI Studio)', 'Groq']) {
      expect(row(name).querySelector('a[href^="https://"]')?.textContent).toContain('Sacar key')
    }
    // Connected providers show green light, metrics text and "Añadir otra key".
    const gemini = row('Gemini (Google AI Studio)')
    expect(gemini.textContent).toContain('Conectado')
    expect(gemini.textContent).toContain('98 % éxito · 45 tok/s')
    expect(gemini.querySelector('.bg-emerald-500, [class*="emerald"]')).not.toBeNull()
    expect(buttons().filter(text => text === 'Añadir otra key')).toHaveLength(1)
    expect(buttons()).toContain('Pegar key')
    expect(row('Mistral').textContent).toContain('Falta')
    expect(groups()).toEqual(['Top 10 Free', 'Free'])
    expect(container.textContent).not.toMatch(/Cerebras|SilvR|Zro \/ MoonMath/)
    expect(container.querySelectorAll('input[aria-label="Buscar proveedor gratis"]')).toHaveLength(1)

    const filtro = [...container.querySelectorAll('button')].find(b => b.textContent?.startsWith('Proveedores con suscripción'))!
    await act(async () => { filtro.click() })
    for (const name of ['ChatGPT (OpenAI)', 'Claude (Anthropic)', 'DeepSeek', 'Grok (xAI)', 'Kimi (Moonshot)']) {
      expect(row(name).querySelector('a[href^="https://"]')?.textContent).toContain('Sacar key')
    }
    const claude = row('Claude (Anthropic)')
    expect(claude.textContent).toContain('Conectado')
    expect(claude.textContent).toContain('99 % éxito')
    expect(claude.textContent).not.toContain('tok/s')
    expect(buttons().filter(text => text === 'Añadir otra key')).toHaveLength(1)
    expect(groups()).toEqual(['Con suscripción'])
  } finally {
    act(() => root.unmount())
    client.clear()
    container.remove()
    vi.unstubAllGlobals()
  }
})

it('shows catalog order without error if analytics request fails', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString()
    if (url.includes('/api/analytics/by-platform')) {
      return new Response('boom', { status: 500 })
    }
    return Response.json([])
  }))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  try {
    await act(async () => root.render(
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="es"><ProviderGuide /></I18nProvider>
      </QueryClientProvider>,
    ))
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)) })

    const groups = () => [...container.querySelectorAll('span.uppercase')].map(el => el.textContent)
    expect(groups()).toEqual(['Top 10 Free', 'Free'])
    expect(container.querySelector('[role="alert"]')).toBeNull()

    const filtro = [...container.querySelectorAll('button')].find(b => b.textContent?.startsWith('Proveedores con suscripción'))!
    await act(async () => { filtro.click() })
    expect(groups()).toEqual(['Con suscripción'])
    expect(container.querySelector('[role="alert"]')).toBeNull()
  } finally {
    act(() => root.unmount())
    client.clear()
    container.remove()
    vi.unstubAllGlobals()
  }
})
