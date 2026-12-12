import { describe, expect, it } from 'vitest'
import { esfuerzosDe, opcionesModelo, separar, unir } from './modelo-razonamiento'

describe('separar', () => {
  it.each([
    ['codex', '@xhigh', { modelo: null, esfuerzo: 'xhigh' }],
    ['codex', 'gpt-6.2-sol', { modelo: 'gpt-6.2-sol', esfuerzo: null }],
    ['codex', 'gpt-6.1-terra@max', { modelo: 'gpt-6.1-terra', esfuerzo: 'max' }],
    ['opencode', 'opencode/big-pickle@high', { modelo: 'opencode/big-pickle', esfuerzo: 'high' }],
    ['labcron', 'labcron/auto:balanced', { modelo: 'labcron/auto:balanced', esfuerzo: null }],
    ['agy', 'gemini-4-hydrogen-xhigh', { modelo: 'gemini-4-hydrogen', esfuerzo: 'xhigh' }],
    ['agy', 'gemini-4-hydrogen', { modelo: 'gemini-4-hydrogen', esfuerzo: null }],
    ['gemini-cli', 'gemini-4', { modelo: 'gemini-4', esfuerzo: null }],
    ['codex', null, { modelo: null, esfuerzo: null }],
  ])('separa %s %s', (id, valor, partes) => {
    expect(separar(id, valor)).toEqual(partes)
  })
})

describe('unir', () => {
  it.each([
    ['codex', { modelo: null, esfuerzo: null }, {}, null],
    ['codex', { modelo: null, esfuerzo: 'xhigh' }, {}, '@xhigh'],
    ['codex', { modelo: 'gpt-6.2-sol', esfuerzo: null }, {}, 'gpt-6.2-sol'],
    ['codex', { modelo: 'gpt-6.1-terra', esfuerzo: 'max' }, {}, 'gpt-6.1-terra@max'],
    ['opencode', { modelo: null, esfuerzo: 'high' }, {}, null],
    ['opencode', { modelo: 'opencode/big-pickle', esfuerzo: 'high' }, {}, 'opencode/big-pickle@high'],
    ['labcron', { modelo: null, esfuerzo: 'high' }, {}, null],
    ['labcron', { modelo: 'labcron/auto:balanced', esfuerzo: null }, {}, 'labcron/auto:balanced'],
    ['agy', { modelo: null, esfuerzo: null }, {}, null],
    ['agy', { modelo: 'gemini-4-hydrogen', esfuerzo: 'xhigh' }, {}, 'gemini-4-hydrogen-xhigh'],
    ['agy', { modelo: 'gemini-4-hydrogen', esfuerzo: null }, { esfuerzosDeFam: ['high', 'xhigh', 'medium', 'low'] }, 'gemini-4-hydrogen-medium'],
    ['agy', { modelo: 'gemini-4-hydrogen', esfuerzo: null }, { esfuerzosDeFam: ['low', 'high'] }, 'gemini-4-hydrogen-low'],
    ['agy', { modelo: null, esfuerzo: 'high' }, { predeterminado: 'gemini-3.8-flash-medium' }, 'gemini-3.8-flash-high'],
    ['gemini-cli', { modelo: 'gemini-4', esfuerzo: null }, {}, 'gemini-4'],
  ])('une %s %o', (id, partes, opciones, esperado) => {
    expect(unir(id, partes, opciones)).toBe(esperado)
  })
})

describe('ida y vuelta', () => {
  it.each([
    ['codex', '@xhigh'],
    ['codex', 'gpt-6.2-sol'],
    ['codex', 'gpt-6.1-terra@max'],
    ['opencode', 'opencode/big-pickle@high'],
    ['agy', 'gemini-4-hydrogen-xhigh'],
    ['agy', 'gemini-3.8-flash-medium'],
  ])('unir(separar(%s, %s))', (id, valor) => {
    expect(unir(id, separar(id, valor))).toBe(valor)
  })

  it('null vuelve a null', () => {
    for (const id of ['codex', 'opencode', 'labcron', 'agy', 'gemini-cli', 'local']) {
      expect(unir(id, separar(id, null))).toBeNull()
    }
  })
})

describe('opcionesModelo', () => {
  it('agy usa las familias de los razonamientos', () => {
    expect(opcionesModelo('agy', {
      modelos: ['gemini-4-hydrogen-high', 'gemini-4-hydrogen-low'],
      razonamientos: { 'gemini-4-hydrogen': ['high', 'low'] },
    })).toEqual(['gemini-4-hydrogen'])
  })

  it('agy deriva la familia del modelo sin sufijo si no hay razonamientos', () => {
    expect(opcionesModelo('agy', {
      modelos: ['gemini-4-hydrogen-high', 'gemini-4-hydrogen-low', 'gemini-3.8-flash-medium'],
    })).toEqual(['gemini-4-hydrogen', 'gemini-3.8-flash'])
  })

  it('otros ids devuelven los modelos tal cual', () => {
    expect(opcionesModelo('opencode', {
      modelos: ['opencode/big-pickle', 'opencode/deepseek-v4.1-flash-free'],
    })).toEqual(['opencode/big-pickle', 'opencode/deepseek-v4.1-flash-free'])
  })
})

describe('esfuerzosDe', () => {
  const codex = {
    razonamientos: { 'gpt-6.2-sol': ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'] },
    predeterminadoCli: 'gpt-6.2-sol',
  }
  it('usa el modelo elegido', () => {
    expect(esfuerzosDe('codex', 'gpt-6.2-sol', codex)).toEqual(['low', 'medium', 'high', 'xhigh', 'max', 'ultra'])
  })
  it('sin modelo usa el predeterminadoCli de codex', () => {
    expect(esfuerzosDe('codex', null, codex)).toContain('xhigh')
  })
  it('agy usa la familia del predeterminado', () => {
    expect(esfuerzosDe('agy', null, {
      razonamientos: { 'gemini-4-hydrogen': ['high', 'xhigh', 'medium', 'low'] },
    }, 'gemini-3.8-flash-medium')).toEqual([])
    expect(esfuerzosDe('agy', null, {
      razonamientos: { 'gemini-3.8-flash': ['high', 'medium', 'low'] },
    }, 'gemini-3.8-flash-medium')).toEqual(['high', 'medium', 'low'])
  })
  it('devuelve [] si no hay lista', () => {
    expect(esfuerzosDe('opencode', 'opencode/big-pickle', {})).toEqual([])
  })
})
