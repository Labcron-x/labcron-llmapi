// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { Chain } from '@/components/chain-manager'
import { I18nProvider } from '@/i18n'
import { ProfileOrchestrator } from './profile-orchestrator'

const chain = (id: number, name: string) => ({ id, name }) as Chain

it('activates, replaces and deactivates a profile for Claude and Codex, and blocks invalid names', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const state: Record<string, number | null> = { claude: 2, codex: null }
  const puts: Array<[string, unknown]> = []
  vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
    const provider = path.split('/').pop()!
    if (init?.method === 'PUT') {
      const { perfilId } = JSON.parse(String(init.body))
      state[provider] = perfilId
      puts.push([provider, perfilId])
    }
    return Response.json({ perfilId: state[provider] })
  }))

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  const render = (profile: Chain) => act(async () => root.render(
    <QueryClientProvider client={client}>
      <I18nProvider initialLocale="en">
        <ProfileOrchestrator profile={profile} profiles={{ data: [chain(1, 'programmer'), chain(2, 'writer')] }} />
      </I18nProvider>
    </QueryClientProvider>,
  ))
  const row = (label: string) => [...container.querySelectorAll('div.font-medium')].find(el => el.textContent === label)!.parentElement!
  const toggle = (label: string) => row(label).parentElement!.querySelector<HTMLButtonElement>('[role="switch"]')!

  try {
    await render(chain(1, 'programmer'))
    await settle()
    expect(row('Claude orchestrator').textContent).toContain('Active with writer')
    expect(row('Claude orchestrator').textContent).toContain('Turning it on replaces writer.')
    expect(row('Claude orchestrator').querySelector('.bg-gray-400')).not.toBeNull()
    expect(row('Codex orchestrator').textContent).toContain('Off')

    await act(async () => toggle('Claude orchestrator').click())
    await settle()
    expect(puts).toEqual([['claude', 1]])
    expect(row('Claude orchestrator').textContent).toContain('Active with programmer')
    expect(row('Claude orchestrator').querySelector('.bg-emerald-500')).not.toBeNull()

    await act(async () => toggle('Codex orchestrator').click())
    await settle()
    expect(puts[1]).toEqual(['codex', 1])

    await act(async () => toggle('Claude orchestrator').click())
    await settle()
    expect(puts[2]).toEqual(['claude', null])
    expect(row('Claude orchestrator').textContent).toContain('Off')

    await render(chain(3, 'my profile'))
    await settle()
    expect(container.textContent).toContain('cannot be activated')
    expect(toggle('Claude orchestrator').getAttribute('aria-disabled')).toBe('true')
  } finally {
    act(() => root.unmount())
    client.clear()
    container.remove()
    vi.unstubAllGlobals()
  }
})
