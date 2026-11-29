import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labcron-claude-'))
const S1 = '11111111-1111-4111-8111-111111111111'
const S2 = '22222222-2222-4222-8222-222222222222'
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
  fs.writeFileSync(path.join(p, 'no-es-uuid.jsonl'), linea({ type: 'user', cwd: '/x', message: { role: 'user', content: 'hola' } }))
})
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); delete process.env.CLAUDE_CONFIG_DIR })

describe('labcron: conversaciones de Claude Code', () => {
  it('lista solo conversaciones válidas con título limpio, carpeta y mensajes', async () => {
    const { listClaudeSessions } = await import('../../routes/labcron.js')
    const s = listClaudeSessions()
    expect(s.map(x => x.sessionId)).toEqual([S1])
    expect(s[0]).toMatchObject({ cwd: CWD, title: 'Arregla el login', mensajes: 2 })
  })
  it('arma los comandos para seguir la conversación sin mostrar la clave', async () => {
    const { continueCommands } = await import('../../routes/labcron.js')
    const c = continueCommands(S1, CWD, 'http://127.0.0.1:3001')
    expect(c.orquestador).toBe(`cd "${CWD}" && claude-labcron --resume ${S1}`)
    expect(c.bash).toContain('ANTHROPIC_AUTH_TOKEN="$LABCRON_KEY"')
    expect(c.bash).not.toMatch(/freellmapi-/)
  })
})
