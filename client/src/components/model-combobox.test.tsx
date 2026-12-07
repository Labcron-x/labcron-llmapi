// @vitest-environment jsdom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { SettingsRail } from './playground/settings-rail'

vi.mock('@/i18n', async () => {
  const { default: es } = await import('@/i18n/locales/es.json')
  const labels = new Map<string, string>([
    ...Object.entries(es.playground.origin).map(([key, value]): [string, string] => [`playground.origin.${key}`, value]),
    ['playground.searchModels', es.playground.searchModels],
    ['playground.selectModel', es.playground.selectModel],
  ])
  return { useI18n: () => ({ t: (key: string) => labels.get(key) ?? key }) }
})

it('shows and searches origin badges, counts models, and filters without changing the selection', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const onSelectModel = vi.fn()
  const disabled = { enabled: false, value: 0 }

  try {
    await act(async () => root.render(
      <SettingsRail
        open
        onToggle={vi.fn()}
        modelValue="openai-model"
        modelOptions={[
          { value: 'auto', label: 'Auto' },
          { value: 'fusion', label: 'Fusion' },
          { value: 'auto:fast', label: 'Fast chain' },
          { value: 'openai-model', label: 'Remote model', origin: 'nube' },
          { value: 'custom-model', label: 'Custom model', origin: 'strata' },
        ]}
        onSelectModel={onSelectModel}
        noModels={false}
        dictationValue="auto"
        dictationOptions={[]}
        onSelectDictation={vi.fn()}
        systemPrompt=""
        onSystemPromptChange={vi.fn()}
        sampling={{ temperature: disabled, topP: disabled, maxTokens: disabled }}
        onSamplingChange={vi.fn()}
        webSearch={false}
        onWebSearchChange={vi.fn()}
        webSearchAvailable={false}
        webSearchChain=""
      />,
    ))

    const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="Seleccionar modelo"]')!
    await act(async () => trigger.click())

    const group = document.querySelector('[role="group"][aria-label="Filtrar por origen"]')!
    const [all, cloud, local, strata] = group.querySelectorAll('button')
    expect([...group.querySelectorAll('button')].map(button => button.textContent)).toEqual([
      'Todos 2', 'Nube 1', 'Local 0', 'Strata 1',
    ])
    expect(all.getAttribute('aria-pressed')).toBe('true')
    expect(local.disabled).toBe(true)

    const dialog = group.closest('[role="dialog"]')!
    const modelRows = () => [...dialog.querySelectorAll('button')]
      .filter(button => !group.contains(button)).map(button => button.textContent)
    expect(modelRows()).toEqual(['Auto', 'Fusion', 'Fast chain', 'Remote modelNube', 'Custom modelStrata'])

    const input = dialog.querySelector('input')!
    async function search(value: string) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    await search('strata')
    expect(modelRows()).toEqual(['Custom modelStrata'])
    await search('nube')
    expect(modelRows()).toEqual(['Remote modelNube'])
    await search('')

    await act(async () => strata.click())
    expect(strata.getAttribute('aria-pressed')).toBe('true')
    expect(modelRows()).toEqual(['Custom modelStrata'])
    expect(trigger.textContent).toBe('Remote model')
    expect(onSelectModel).not.toHaveBeenCalled()

    await act(async () => cloud.click())
    expect(modelRows()).toEqual(['Remote modelNube'])
    await act(async () => all.click())
    expect(modelRows()).toHaveLength(5)
  } finally {
    await act(async () => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})
