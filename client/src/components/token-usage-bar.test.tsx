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
