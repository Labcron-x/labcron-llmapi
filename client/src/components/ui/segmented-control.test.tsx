// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { SegmentedControl } from './segmented-control'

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

it('renders a badge span with number and title when badge is provided, and no pill without badge', () => {
  act(() => {
    root.render(
      <SegmentedControl
        value="providers"
        onValueChange={() => {}}
        options={[
          { value: 'providers', label: 'Providers', badge: 80, badgeTitle: '3 of 80 providers configured' },
          { value: 'apiKey', label: 'API Key' },
        ]}
      />,
    )
  })

  const buttons = container.querySelectorAll('button')
  expect(buttons).toHaveLength(2)

  const badge = buttons[0].querySelector('span')
  expect(badge).not.toBeNull()
  expect(badge?.textContent).toBe('80')
  expect(badge?.getAttribute('title')).toBe('3 of 80 providers configured')
  expect(buttons[0].querySelector('p')).toBeNull()

  expect(buttons[1].querySelector('span')).toBeNull()
})

it('renders badge when value is 0', () => {
  act(() => {
    root.render(
      <SegmentedControl
        value="providers"
        onValueChange={() => {}}
        options={[{ value: 'providers', label: 'Providers', badge: 0, badgeTitle: '0 of 0 providers configured' }]}
      />,
    )
  })

  const badge = container.querySelector('button span')
  expect(badge).not.toBeNull()
  expect(badge?.textContent).toBe('0')
})
