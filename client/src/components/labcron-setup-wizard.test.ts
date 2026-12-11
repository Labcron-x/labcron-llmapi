import { describe, expect, it } from 'vitest'
import { ayudaError, estadoProveedor } from './labcron-setup-wizard'

describe('estadoProveedor (luz del asistente)', () => {
  it('naranja si falta, verde si alguna funciona, rojo si fallan', () => {
    expect(estadoProveedor([])).toEqual({ color: 'naranja', texto: 'Falta' })
    expect(estadoProveedor([{ status: 'unknown' }]).color).toBe('naranja')
    expect(estadoProveedor([{ status: 'invalid' }, { status: 'healthy' }]).color).toBe('verde')
    expect(estadoProveedor([{ status: 'invalid' }])).toEqual({ color: 'rojo', texto: 'Key inválida' })
    expect(estadoProveedor([{ status: 'rate_limited' }]).texto).toBe('Límite alcanzado')
    expect(estadoProveedor([{ status: 'error' }]).texto).toBe('Error')
    expect(estadoProveedor([{ status: 'unknown', autoHealthCheck: false }]).texto).toBe('Guardada · se verifica al usarla')
  })
  it('naranja Apagado si todas las keys tienen enabled: false', () => {
    expect(estadoProveedor([{ status: 'healthy', enabled: false }])).toEqual({ color: 'naranja', texto: 'Apagado' })
  })
  it('rojo Key inválida si hay enabled: false y una inválida', () => {
    expect(estadoProveedor([{ status: 'healthy', enabled: false }, { status: 'invalid' }])).toEqual({ color: 'rojo', texto: 'Key inválida' })
  })
  it('verde si hay keys enabled (enabled: false no cuenta)', () => {
    expect(estadoProveedor([{ status: 'healthy' }, { status: 'healthy', enabled: false }])).toEqual({ color: 'verde', texto: 'Conectado' })
  })
})

describe('ayudaError (qué le falta al cliente)', () => {
  it('reconoce los casos comunes', () => {
    expect(ayudaError('invalid', 'HTTP 401: Invalid API Key', 'Groq').titulo).toBe('La key no es válida')
    expect(ayudaError('error', '{"error":{"message":"Access denied. Please check your network settings."}}', 'Groq').titulo).toBe('El proveedor bloquea tu conexión')
    expect(ayudaError('error', 'You exceeded your current quota, please check your plan and billing details', 'ChatGPT').titulo).toBe('Tu cuenta no tiene saldo')
    expect(ayudaError('rate_limited', null, 'Gemini').titulo).toBe('Se agotó la cuota por ahora')
    expect(ayudaError('error', 'fetch failed: ETIMEDOUT', 'NVIDIA').titulo).toBe('No se pudo conectar con el proveedor')
    expect(ayudaError('error', 'HTTP 500', 'Mistral').titulo).toBe('El proveedor devolvió un error')
  })
  it('nombra al proveedor en la indicación', () => {
    expect(ayudaError('invalid', null, 'Cerebras').hacer).toContain('Cerebras')
    expect(ayudaError('error', 'HTTP 403: Access denied', 'Groq').corto).toBe('Bloqueado')
    expect(ayudaError('invalid', 'JamAI requires both a project ID (proj_…) and a PAT (jamai_pat_…)', 'JamAI').corto).toBe('Falta el proyecto')
  })
})
