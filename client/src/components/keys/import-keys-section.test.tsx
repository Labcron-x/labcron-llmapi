// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nProvider } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { ImportKeysSection } from './import-keys-section'

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }))

let root: Root
let container: HTMLDivElement
let client: QueryClient

beforeAll(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  vi.mocked(apiFetch).mockReset()
  vi.mocked(apiFetch).mockResolvedValue({
    keys: [{ keyName: 'GROQ_KEY', keyValue: 'gsk_test', detectedPlatform: 'groq', prefix: 'gsk_' }],
    total: 1,
    skipped: [],
    duplicates: 0,
  })
})

afterEach(() => {
  act(() => root.unmount())
  client.clear()
  container.remove()
  document.body.innerHTML = ''
})

async function flush() {
  for (let i = 0; i < 3; i++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  }
}

async function chooseFile(name: string, contents: string) {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement
  const file = new File([contents], name, { type: 'text/plain' })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
  await flush()
}

it('previews automatically when a file is chosen and shows the import button', async () => {
  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <I18nProvider initialLocale="es"><ImportKeysSection /></I18nProvider>
      </QueryClientProvider>,
    )
  })

  await chooseFile('.env', 'GROQ_KEY=gsk_test')

  expect(vi.mocked(apiFetch)).toHaveBeenCalledWith('/api/keys/preview', expect.objectContaining({ method: 'POST' }))
  const importButton = [...container.querySelectorAll('button')]
    .find(button => button.textContent?.replace(/\s+/g, ' ').trim() === 'Importar 1')
  expect(importButton).toBeTruthy()
  expect(container.querySelector('.sticky')).toBeTruthy()
})
