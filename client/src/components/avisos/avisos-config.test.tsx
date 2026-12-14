// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { AvisosConfig } from './avisos-config'

function montar(nodo: React.ReactNode) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  act(() => root.render(
    <QueryClientProvider client={client}><I18nProvider initialLocale="en">{nodo}</I18nProvider></QueryClientProvider>,
  ))
  const esperar = (comprobar: () => void) => vi.waitFor(comprobar, { timeout: 3000 })
  const boton = (nombre: string) => [...container.querySelectorAll('button')]
    .filter(el => (el.getAttribute('aria-label') ?? el.textContent) === nombre)
  const cerrar = () => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals() }
  return { container, esperar, boton, cerrar }
}

it('shows linked bot with code when telegram is configured but not linked', async () => {
  const estado = { configurado: true, vinculado: false, bot: 'labcron_bot', codigo: { valor: '123456', expira: Date.now() + 60000 } }
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(estado)))
  const { container, esperar, cerrar } = montar(<AvisosConfig />)
  try {
    await esperar(() => expect(container.querySelectorAll('p')).toHaveLength(5))
    expect(container.textContent).toMatch(/Bot @labcron_bot saved/)
    expect(container.textContent).toMatch(/\/vincular 123456/)
    const enlace = [...container.querySelectorAll('a')].find(a => a.getAttribute('href') === 'https://t.me/labcron_bot?start=123456')
    expect(enlace).toBeDefined()
  } finally { cerrar() }
})

it('saves telegram token when Save is clicked', async () => {
  let tokenGuardado: string | null = null
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (typeof url === 'string' && url.includes('/api/labcron/avisos/telegram')) {
      if (init?.method === 'PUT') {
        tokenGuardado = JSON.parse(init.body as string).token
        return Response.json({ configurado: true, vinculado: false, bot: null, codigo: null })
      }
      return Response.json({ configurado: false, vinculado: false, bot: null, codigo: null })
    }
    return new Response(null, { status: 204 })
  }))
  const { container, esperar, boton, cerrar } = montar(<AvisosConfig />)
  try {
    await esperar(() => expect([...container.querySelectorAll('input')]).toHaveLength(2))
    const inputElement = container.querySelector('input[aria-label="Telegram bot token"]') as HTMLInputElement
    const saveButton = boton('Save')[0]
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(inputElement, '123456789:AAABCDEFG')
      inputElement.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => { saveButton?.click() })
    await esperar(() => expect(tokenGuardado).toBe('123456789:AAABCDEFG'))
  } finally { cerrar() }
})