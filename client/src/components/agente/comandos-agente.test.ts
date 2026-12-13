import { expect, it } from 'vitest'
import { duracion, leerComando, textoAyuda, textoTareas } from './comandos-agente'

const t = (clave: string, vars?: Record<string, string | number>) => (vars ? `${clave}${JSON.stringify(vars)}` : clave)

it('reconoce los comandos de barra', () => {
  expect(leerComando('/estado')).toBe('estado')
  expect(leerComando(' /tareas ')).toBe('tareas')
  expect(leerComando('/xyz')).toBe('desconocido')
  expect(leerComando('hola /estado')).toBeNull()
  expect(leerComando('/estado ahora')).toBeNull()
})

it('arma la tabla de tareas y la ayuda', () => {
  expect(duracion(3725)).toBe('1 h 2 min')
  expect(duracion(75)).toBe('1 min 15 s')
  const texto = textoTareas(t, [{ id: 'T9', repo: 'r', agente: 'agy', modelo: 'm|x', estado: 'corriendo', seg: 61, tokens: null, ultimo: '' }])
  expect(texto).toContain('| T9 (r) | agy | m\\|x | agent.taskState.corriendo | 1 min 1 s | — |')
  expect(textoAyuda(t)).toContain('- `/detener` — agent.cmd.help.detener')
})