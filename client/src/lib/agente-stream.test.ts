import { expect, it } from 'vitest'
import { partirEventos } from './agente-stream'

it('parte eventos completos y guarda el trozo incompleto', () => {
  const { eventos, resto } = partirEventos('data: {"tipo":"texto","texto":"Ho"}\n\ndata: {"tipo":"listo"}\n\ndata: {"tipo":"te')
  expect(eventos).toEqual([{ tipo: 'texto', texto: 'Ho' }, { tipo: 'listo' }])
  expect(resto).toBe('data: {"tipo":"te')
})
