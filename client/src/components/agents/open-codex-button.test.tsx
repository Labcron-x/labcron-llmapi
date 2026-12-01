// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { OpenCodexButton } from './open-codex-button'

function deferredResponse() {
  let resolve!: (response: Response) => void
  const promise = new Promise<Response>(done => { resolve = done })
  return { promise, resolve }
}

it.each([
  { carpetas: ['/proyecto', '/otro'], puedeAbrir: true },
  { carpetas: [], puedeAbrir: true },
  { carpetas: ['/proyecto'], puedeAbrir: false },
])('usa la carpeta disponible y respeta el acceso local (%j)', async projects => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const loadingProjects = deferredResponse()
  const opening = deferredResponse()
  const fetchMock = vi.fn<(url: string, options?: RequestInit) => Promise<Response>>(url => {
    if (url.endsWith('/api/labcron/proyectos')) return loadingProjects.promise
    if (url.endsWith('/api/labcron/codex-nuevo')) return opening.promise
    throw new Error(`Unexpected URL: ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  try {
    await act(async () => root.render(
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="en">
          <OpenCodexButton />
        </I18nProvider>
      </QueryClientProvider>,
    ))
    const button = container.querySelector('button')!
    const select = container.querySelector('select')!
    expect(button.textContent).toBe('Open Codex with Labcron')
    expect(button.disabled).toBe(true)
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Loading…')

    await act(async () => loadingProjects.resolve(Response.json(projects)))
    await settle()
    expect(select.value).toBe(projects.carpetas[0] ?? '')
    expect(button.disabled).toBe(!projects.puedeAbrir)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    if (!projects.puedeAbrir) {
      expect(container.textContent).toContain('Open the dashboard on the computer running Labcron')
      button.click()
      expect(fetchMock).toHaveBeenCalledTimes(1)
      return
    }

    if (projects.carpetas.length > 1) {
      await act(async () => {
        select.value = projects.carpetas[1]
        select.dispatchEvent(new Event('change', { bubbles: true }))
      })
      expect(select.value).toBe(projects.carpetas[1])
    }
    await act(async () => button.click())
    await settle()
    const expectedFolder = projects.carpetas[1] ?? projects.carpetas[0]
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringMatching(/\/api\/labcron\/codex-nuevo$/),
      expect.objectContaining({ method: 'POST', body: JSON.stringify(expectedFolder ? { cwd: expectedFolder } : {}) }))
    expect(button.disabled).toBe(true)

    await act(async () => opening.resolve(Response.json({ error: { message: 'fallo' } }, { status: 500 })))
    await settle()
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Could not open the Codex terminal.')
    expect(button.disabled).toBe(false)
  } finally {
    act(() => root.unmount())
    client.clear()
    container.remove()
    vi.unstubAllGlobals()
  }
})
