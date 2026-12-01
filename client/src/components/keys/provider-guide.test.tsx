// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { ProviderGuide } from './provider-guide'

it('lists the step-by-step providers with Sacar key, a status light and Añadir otra key when connected', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async () => Response.json([
    { id: 1, platform: 'google', label: 'Gemini', status: 'healthy', enabled: true },
  ])))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  try {
    await act(async () => root.render(
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="es"><ProviderGuide /></I18nProvider>
      </QueryClientProvider>,
    ))
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })

    const row = (name: string) => [...container.querySelectorAll('tr')].find(tr => tr.textContent?.includes(name))!
    // Main providers from the wizard are all there, each with its "Sacar key" link.
    for (const name of ['ChatGPT (OpenAI)', 'Gemini (Google AI Studio)', 'Mistral', 'NVIDIA', 'Groq']) {
      expect(row(name).querySelector('a[href^="https://"]')?.textContent).toContain('Sacar key')
    }
    // Connected provider: green light with text, and the button offers a second account.
    const gemini = row('Gemini (Google AI Studio)')
    expect(gemini.textContent).toContain('Conectado')
    expect(gemini.querySelector('.bg-emerald-500, [class*="emerald"]')).not.toBeNull()
    const buttons = [...container.querySelectorAll('button')].map(b => b.textContent)
    expect(buttons.filter(text => text === 'Añadir otra key')).toHaveLength(1)
    // Providers without a key keep "Pegar key" and show they are missing.
    expect(buttons).toContain('Pegar key')
    expect(row('Mistral').textContent).toContain('Falta')
    // Free goes first and the well-known providers share one group below it; three providers were retired.
    const groups = [...container.querySelectorAll('span.uppercase')].map(el => el.textContent)
    expect(groups).toEqual(['Free', 'Más proveedores'])
    expect(container.textContent).not.toMatch(/Cerebras|SilvR|Zro \/ MoonMath/)
    // The "free" group is there, with its search box.
    expect(container.querySelector('input[aria-label="Buscar proveedor gratis"]')).not.toBeNull()
  } finally {
    act(() => root.unmount())
    client.clear()
    container.remove()
    vi.unstubAllGlobals()
  }
})
