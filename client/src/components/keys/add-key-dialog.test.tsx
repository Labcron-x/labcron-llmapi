// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { AddKeyDialog } from './add-key-dialog'

async function tabsOf(initialPlatform?: 'groq') {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async () => Response.json([])))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  try {
    await act(async () => root.render(
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="es"><AddKeyDialog open onOpenChange={() => {}} initialPlatform={initialPlatform} /></I18nProvider>
      </QueryClientProvider>,
    ))
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    return [...document.body.querySelectorAll('[role="tab"], [role="radio"]')].map(el => el.textContent?.trim())
  } finally {
    act(() => root.unmount())
    client.clear()
    container.remove()
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
  }
}

it('Añadir clave offers only import and custom endpoint, and the provider pane only for a preselected provider', async () => {
  const generic = await tabsOf()
  expect(generic).toHaveLength(2)
  expect(generic.join(' ')).not.toMatch(/Paso a paso/)
  const forProvider = await tabsOf('groq')
  expect(forProvider).toHaveLength(3)
})
