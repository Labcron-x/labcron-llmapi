import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labcron-claude-'))
const S1 = '11111111-1111-4111-8111-111111111111'
const S2 = '22222222-2222-4222-8222-222222222222'
const S3 = '33333333-3333-4333-8333-333333333333'
const S4 = '44444444-4444-4444-8444-444444444444'
const S5 = '55555555-5555-4555-8555-555555555555'
const CWD = '/home/ana/proyecto'

beforeAll(() => {
  process.env.CLAUDE_CONFIG_DIR = dir
  const p = path.join(dir, 'projects', 'proyecto')
  fs.mkdirSync(p, { recursive: true })
  const linea = (o: unknown) => JSON.stringify(o) + '\n'
  fs.writeFileSync(path.join(p, `${S1}.jsonl`),
    linea({ type: 'user', cwd: CWD, message: { role: 'user', content: '<command-name>/x</command-name>Arregla el login [Image: source: a.png]' } })
    + linea({ type: 'assistant', cwd: CWD, message: { role: 'assistant', content: 'ok' } })
    + linea({ type: 'user', cwd: CWD, message: { role: 'user', content: [{ type: 'text', text: 'y las pruebas' }] } }))
  fs.writeFileSync(path.join(p, `${S2}.jsonl`), linea({ type: 'summary', summary: 'sin mensajes de usuario' }))
  // Arranca con la skill: el cuerpo de la skill y el resumen al compactar no son del usuario; el título de IA es genérico.
  fs.writeFileSync(path.join(p, `${S3}.jsonl`),
    linea({ type: 'user', cwd: CWD, message: { role: 'user', content: '<command-message>orquestar-agentes</command-message>\n<command-name>/orquestar-agentes</command-name>' } })
    + linea({ type: 'user', cwd: CWD, message: { role: 'user', content: [{ type: 'text', text: 'Base directory for this skill: C:\\skills\\orquestar-agentes' }] } })
    + linea({ type: 'user', cwd: CWD, message: { role: 'user', content: [{ type: 'tool_result', content: 'salida' }] } })
    + linea({ type: 'user', cwd: CWD, message: { role: 'user', content: 'Oculta Perfiles de modelos del menú' } })
    + linea({ type: 'user', cwd: CWD, isMeta: true, message: { role: 'user', content: 'aviso interno' } })
    + linea({ type: 'user', cwd: CWD, message: { role: 'user', content: 'This session is being continued from a previous conversation' } })
    + linea({ type: 'ai-title', aiTitle: 'Skill /orquestar-agentes' })
    + linea({ type: 'user', cwd: CWD, message: { role: 'user', content: 'Súbelo' } })
    + linea({ type: 'user', cwd: CWD, message: { role: 'user', content: '<task-notification>\n<task-id>x</task-id>\n</task-notification>' } }))
  // Título puesto por la persona con /rename: gana sobre el resto.
  fs.writeFileSync(path.join(p, `${S4}.jsonl`),
    linea({ type: 'user', cwd: CWD, message: { role: 'user', content: '<command-name>/orquestar-agentes</command-name>\n<command-args>Lee docs/agentes/ESTADO.md</command-args>' } })
    + linea({ type: 'ai-title', aiTitle: 'Revisión del estado' })
    + linea({ type: 'custom-title', customTitle: 'Cliente ACME' }))
  // Sin título propio: el de IA, si dice algo, y los argumentos del comando como primer mensaje.
  fs.writeFileSync(path.join(p, `${S5}.jsonl`),
    linea({ type: 'user', cwd: CWD, message: { role: 'user', content: '<command-name>/orquestar-agentes</command-name>\n<command-args>Lee docs/agentes/ESTADO.md</command-args>' } })
    + linea({ type: 'ai-title', aiTitle: 'Revisión del estado' })
    + linea({ type: 'user', cwd: CWD, message: { role: 'user', content: 'C:/Program Files/Git/orquestar-agentes' } }))
  const t = Date.now() / 1000
  ;[S1, S3, S4, S5].forEach((s, i) => fs.utimesSync(path.join(p, `${s}.jsonl`), t - i, t - i))
  fs.writeFileSync(path.join(p, 'no-es-uuid.jsonl'), linea({ type: 'user', cwd: '/x', message: { role: 'user', content: 'hola' } }))
})
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); delete process.env.CLAUDE_CONFIG_DIR })

describe('labcron: conversaciones de Claude Code', () => {
  it('lista solo conversaciones válidas con título limpio, carpeta y mensajes', async () => {
    const { listClaudeSessions } = await import('../../routes/labcron.js')
    const s = listClaudeSessions()
    expect(s.map(x => x.sessionId)).toEqual([S1, S3, S4, S5])
    expect(s[0]).toMatchObject({ cwd: CWD, title: 'Arregla el login', mensajes: 2, ultimo: 'y las pruebas' })
  })
  it('usa un título entendible: el propio, el de IA si no es genérico o lo primero que escribió la persona', async () => {
    const { listClaudeSessions } = await import('../../routes/labcron.js')
    const s = listClaudeSessions()
    expect(s[1]).toMatchObject({ title: 'Oculta Perfiles de modelos del menú', mensajes: 2, ultimo: 'Súbelo' })
    expect(s[2]).toMatchObject({ title: 'Cliente ACME', mensajes: 1 })
    expect(s[2].ultimo).toBeUndefined()
    expect(s[3]).toMatchObject({ title: 'Revisión del estado', mensajes: 2, ultimo: '/orquestar-agentes' })
  })
  it('arma los comandos para seguir la conversación sin mostrar la clave', async () => {
    const { continueCommands } = await import('../../routes/labcron.js')
    const c = continueCommands(S1, CWD, 'http://127.0.0.1:3001')
    expect(c.orquestador).toBe(`cd "${CWD}" && claude-labcron --resume ${S1}`)
    expect(c.bash).toContain('ANTHROPIC_AUTH_TOKEN="$LABCRON_KEY"')
    expect(c.bash).not.toMatch(/freellmapi-/)
  })
})
