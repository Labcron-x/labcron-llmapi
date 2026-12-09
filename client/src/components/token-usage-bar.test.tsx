// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

if (!globalThis.localStorage) {
  const store = new Map<string, string>()
  // @ts-expect-error minimal shim
  globalThis.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  }
}

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  }
}

import { I18nProvider } from '@/i18n'
import { formatTokens, type TokenUsageData } from '@/lib/routing'
import { TokenUsageBar } from './token-usage-bar'

let root: Root
let container: HTMLDivElement

beforeAll(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function renderBar(totalBudget: number, totalUsed: number) {
  const data: TokenUsageData = {
    totalBudget,
    totalUsed,
    models: [
      {
        modelDbId: 1,
        displayName: 'Test Model',
        platform: 'openai',
        intelligenceRank: 1,
        budget: totalBudget,
        used: totalUsed,
      },
    ],
  }

  act(() => {
    root.render(
      <I18nProvider initialLocale="en">
        <TokenUsageBar data={data} />
      </I18nProvider>,
    )
  })
}

describe('TokenUsageBar remaining meter', () => {
  const cases = [
    { totalBudget: 1_000, totalUsed: 1_000, expectedRemaining: '0' },
    { totalBudget: 1_000, totalUsed: 50, expectedRemaining: '950' },
    { totalBudget: 15_000, totalUsed: 2_500, expectedRemaining: '12.5K' },
    { totalBudget: 1_000_000_000, totalUsed: 100_000, expectedRemaining: '999.9M' },
    { totalBudget: 1_300_000_000, totalUsed: 100_000_000, expectedRemaining: '1.2B' },
    { totalBudget: 1_235_000_000_000, totalUsed: 500_000_000, expectedRemaining: '1234.5B' },
  ]

  it.each(cases)(
    'renders remaining=$expectedRemaining at 40px while keeping used span unstyled',
    ({ totalBudget, totalUsed, expectedRemaining }) => {
      renderBar(totalBudget, totalUsed)

      const header = container.querySelector('section > div') as HTMLDivElement
      expect(header.className).toContain('flex-wrap')

      const spans = Array.from(header.querySelectorAll('span.text-foreground.font-medium')) as HTMLSpanElement[]
      expect(spans).toHaveLength(2)

      const [remainingSpan, usedSpan] = spans
      expect(remainingSpan.textContent).toBe(expectedRemaining)
      expect(remainingSpan.style.fontSize).toBe('40px')
      expect(remainingSpan.className).toContain('whitespace-nowrap')
      expect(remainingSpan.className).toContain('leading-none')

      const meterSpan = header.querySelector('span.text-base') as HTMLSpanElement
      expect(meterSpan).toBe(remainingSpan.parentElement)
      expect(meterSpan.textContent).toContain(`${expectedRemaining} Tokens remaining`)

      expect(usedSpan.textContent).toBe(formatTokens(totalUsed))
      expect(usedSpan.style.fontSize).toBe('')
    },
  )
})

describe('TokenUsageBar · fila «IA Sin API»', () => {
  function renderData(data: TokenUsageData) {
    act(() => {
      root.render(
        <I18nProvider initialLocale="en">
          <TokenUsageBar data={data} />
        </I18nProvider>,
      )
    })
  }
  const base: TokenUsageData = {
    totalBudget: 1_000_000,
    totalUsed: 250_000,
    models: [{ modelDbId: 1, displayName: 'Test Model', platform: 'openai', intelligenceRank: 1, budget: 1_000_000, used: 250_000 }],
  }

  it('va primero con restante/estimado y no cambia el total publicado', () => {
    renderData({ ...base, keyless: { used: 58_400_000, estimate: 200_000_000, models: 49 } })
    const filas = Array.from(container.querySelectorAll('.grid > div'))
    expect(filas[0].textContent).toContain('AI Without API')
    expect(filas[0].textContent).toContain(`≈${formatTokens(141_600_000)}/≈${formatTokens(200_000_000)}`)
    expect(filas[1].textContent).toContain('Test Model')
    expect(container.textContent).toContain(`${formatTokens(750_000)} Tokens remaining`)
  })

  it('no aparece sin datos o sin modelos sin key, y muestra — sin estimado', () => {
    renderData(base)
    expect(container.textContent).not.toContain('AI Without API')
    renderData({ ...base, keyless: { used: 0, estimate: 0, models: 0 } })
    expect(container.textContent).not.toContain('AI Without API')
    renderData({ ...base, keyless: { used: 0, estimate: 0, models: 3 } })
    const fila = Array.from(container.querySelectorAll('.grid > div'))[0]
    expect(fila.textContent).toContain('AI Without API')
    expect(fila.textContent).toContain('—')
  })
})

describe('TokenUsageBar · uso de modelos sin cuota', () => {
  it('lo muestra junto a «sin cuota publicada» y no lo descuenta del restante', () => {
    act(() => {
      root.render(
        <I18nProvider initialLocale="en">
          <TokenUsageBar data={{
            totalBudget: 1_000_000,
            totalUsed: 100_000,
            unbudgetedUsed: 4_000_000,
            models: [
              { modelDbId: 1, displayName: 'Con cuota', platform: 'openai', intelligenceRank: 1, budget: 1_000_000, used: 100_000 },
              { modelDbId: 2, displayName: 'Sin cuota', platform: 'kilo', intelligenceRank: 2, budget: 0, used: 4_000_000 },
            ],
          }} />
        </I18nProvider>,
      )
    })
    expect(container.textContent).toContain(`${formatTokens(900_000)} Tokens remaining`)
    expect(container.textContent).toContain(`${formatTokens(4_000_000)} used`)
  })
})
