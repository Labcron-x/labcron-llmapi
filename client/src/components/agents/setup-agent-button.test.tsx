// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { SetupAgentButton } from './setup-agent-button'

it('checks locality and shows the preview before writing the configuration', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const changed = { path: '/home/test/settings.json', changed: true }
  const unchanged = { path: '/home/test/other.json', changed: false }
  const backupPath = '/home/test/settings.json.bak'
  const note = 'Export FREELLMAPI_API_KEY before starting the agent.'
  const fetchMock = vi.fn<(url: string, options?: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(Response.json({ ok: true, files: [changed, unchanged], notes: [] }))
    .mockResolvedValueOnce(Response.json({ ok: true, files: [changed, unchanged], notes: [] }))
    .mockResolvedValueOnce(Response.json({ ok: true, files: [{ ...changed, backupPath }, unchanged], notes: [note] }))
    .mockResolvedValueOnce(Response.json({ ok: false, error: 'CLI unavailable' }, { status: 501 }))
  vi.stubGlobal('fetch', fetchMock)

  const client = new QueryClient()
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const render = (local: boolean | undefined) => act(async () => root.render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale="en">
        <SetupAgentButton tool="claude" local={local} accessError={false} />
      </I18nProvider>
    </QueryClientProvider>,
  ))
  const button = (label: string) => Array.from(container.querySelectorAll('button'))
    .find(element => element.textContent === label)!
  const click = async (label: string) => {
    await act(async () => button(label).click())
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  }
  const expectAction = (action: string) => expect(fetchMock).toHaveBeenLastCalledWith(
    expect.stringMatching(/\/api\/agents\/setup$/),
    expect.objectContaining({ method: 'POST', body: JSON.stringify({ tool: 'claude', action }) }),
  )

  try {
    await render(undefined)
    expect(button('Configure').disabled).toBe(true)
    expect(container.textContent).toContain('Loading')
    await render(false)
    expect(button('Configure').disabled).toBe(true)
    expect(container.textContent).toContain('Open the dashboard on the computer running Labcron')
    expect(fetchMock).not.toHaveBeenCalled()

    await render(true)
    await click('Configure')
    expectAction('details')
    expect(container.textContent).toContain(changed.path)
    expect(container.textContent).toContain('Will change')
    expect(container.textContent).toContain(unchanged.path)
    expect(container.textContent).toContain('No changes')
    await click('Cancel')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await click('Configure')
    await click('Confirm')
    expectAction('apply')
    expect(container.textContent).toContain('Configuration saved')
    expect(container.textContent).toContain(backupPath)
    expect(container.textContent).toContain(note)
    expect(container.textContent).not.toContain(unchanged.path)

    await click('Configure')
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Copy the command above')
  } finally {
    act(() => root.unmount())
    client.clear()
    container.remove()
    vi.unstubAllGlobals()
  }
})
