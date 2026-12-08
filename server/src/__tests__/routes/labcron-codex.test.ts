import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labcron-codex-'))
const S1 = '11111111-1111-4111-8111-111111111111'
const S2 = '22222222-2222-4222-8222-222222222222'
const S3 = '33333333-3333-4333-8333-333333333333'
const EXEC = '44444444-4444-4444-8444-444444444444'
const CWD = '/home/ana/proyecto'
const sesiones = path.join(dir, 'sessions', '2026', '01')
const config = path.join(dir, 'config.toml')
const linea = (o: unknown) => JSON.stringify(o) + '\n'

beforeAll(() => {
  process.env.CODEX_HOME = dir
  fs.mkdirSync(sesiones, { recursive: true })
  const f1 = path.join(sesiones, `rollout-${S1}.jsonl`)
  fs.writeFileSync(f1,
    linea({ type: 'session_meta', payload: { id: S1, cwd: CWD, source: 'cli' } })
    + '{json roto\n'
    + linea({ type: 'event_msg', payload: { type: 'user_message', message: [{ type: 'input_text', text: '<system-reminder>interno</system-reminder>Arregla el login [Image: source: a.png]' }] } })
    + linea({ type: 'event_msg', payload: { type: 'user_message', message: 'y las pruebas' } }))
  const f2 = path.join(sesiones, `rollout-${S2}.jsonl`)
  fs.writeFileSync(f2,
    linea({ type: 'session_meta', payload: { id: S2, cwd: CWD, source: 'cli' } })
    + linea({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '# AGENTS.md haz caso' }] } })
    + linea({ type: 'response_item', payload: { type: 'message', role: 'user', content: null } })
    + linea({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Revisa las pruebas' }] } })
    + linea({ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'input_text', text: 'no cuenta' }] } }))
  const f3 = path.join(sesiones, `rollout-${S3}.jsonl`)
  fs.writeFileSync(f3,
    linea({ type: 'session_meta', payload: { id: S3, cwd: CWD, source: 'cli' } })
    + linea({ type: 'event_msg', payload: { type: 'user_message', message: 'x'.repeat(200) } }))
  const f4 = path.join(sesiones, `rollout-${EXEC}.jsonl`)
  fs.writeFileSync(f4,
    linea({ type: 'session_meta', payload: { id: EXEC, cwd: CWD, source: 'exec' } })
    + linea({ type: 'event_msg', payload: { type: 'user_message', message: 'no debe aparecer' } }))
  fs.writeFileSync(config, 'model = "gpt-5"\n[profiles.labcron]\nmodel = "gpt-5"\n')
  // Nombre que Codex le pone a la conversación; el último gana.
  fs.writeFileSync(path.join(dir, 'session_index.jsonl'),
    linea({ id: S2, thread_name: 'Nombre viejo' }) + '{roto\n' + linea({ id: S2, thread_name: 'Pruebas del cliente' }))
  fs.utimesSync(f1, new Date('2026-01-03T00:00:00Z'), new Date('2026-01-03T00:00:00Z'))
  fs.utimesSync(f4, new Date('2026-01-02T12:00:00Z'), new Date('2026-01-02T12:00:00Z'))
  fs.utimesSync(f2, new Date('2026-01-02T00:00:00Z'), new Date('2026-01-02T00:00:00Z'))
  fs.utimesSync(f3, new Date('2026-01-01T00:00:00Z'), new Date('2026-01-01T00:00:00Z'))
})
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); delete process.env.CODEX_HOME })

describe('labcron: conversaciones de Codex', () => {
  it('lista sesiones válidas, sin exec, ordenadas por fecha y con título limpio', async () => {
    const { listCodexSessions } = await import('../../routes/labcron.js')
    const s = listCodexSessions()
    expect(s.map(x => x.sessionId)).toEqual([S1, S2, S3])
    expect(s.map(x => x.updatedAt)).toEqual([
      '2026-01-03T00:00:00.000Z', '2026-01-02T00:00:00.000Z', '2026-01-01T00:00:00.000Z',
    ])
    expect(s[0]).toMatchObject({ cwd: CWD, title: 'Arregla el login', mensajes: 2, ultimo: 'y las pruebas' })
    expect(s[1]).toMatchObject({ title: 'Pruebas del cliente', mensajes: 1 })
    expect(s[1].ultimo).toBeUndefined()
    expect(s[2].title).toHaveLength(140)
  })
  it('respeta el límite de sesiones', async () => {
    const { listCodexSessions } = await import('../../routes/labcron.js')
    expect(listCodexSessions(1).map(x => x.sessionId)).toEqual([S1])
  })
  it('detecta el perfil labcron solo si está en su propia línea', async () => {
    const { codexTieneperfil } = await import('../../routes/labcron.js')
    expect(codexTieneperfil()).toBe(true)
    fs.writeFileSync(config, 'model = "[profiles.labcron]"\n')
    expect(codexTieneperfil()).toBe(false)
    fs.rmSync(config)
    expect(codexTieneperfil()).toBe(false)
    fs.writeFileSync(config, '  [profiles.labcron]  \n')
    expect(codexTieneperfil()).toBe(true)
  })
  it('devuelve las sesiones y el estado del perfil por HTTP', async () => {
    const express = (await import('express')).default
    const { labcronRouter } = await import('../../routes/labcron.js')
    const app = express()
    app.use(express.json())
    app.use('/api/labcron', labcronRouter)
    const server = app.listen(0, '127.0.0.1')
    if (!server.listening) await new Promise<void>(resolve => server.once('listening', () => resolve()))
    const { port } = server.address() as { port: number }
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/labcron/codex-sessions`)
      const body: any = await res.json()
      expect(res.status).toBe(200)
      expect(body.perfilLabcron).toBe(true)
      const comando: string = body.sessions[0].comandos.orquestador
      expect(comando.startsWith(`cd "${CWD}" && codex resume ${S1} `)).toBe(true)
      expect(comando).toContain(`-c model_providers.orq_labcron.base_url=http://127.0.0.1:${port}/v1`)
      expect(comando).toContain('-m auto:smart')
      expect(comando).not.toContain('--profile')
    } finally {
      server.close()
    }
  })
  it('arma el comando de reanudación con y sin cadena', async () => {
    const { codexCommand } = await import('../../routes/labcron.js')
    const url = 'http://localhost:3001'
    const proveedor = '-c model_provider=orq_labcron -c model_providers.orq_labcron.name=Labcron '
      + '-c model_providers.orq_labcron.base_url=http://localhost:3001/v1 '
      + '-c model_providers.orq_labcron.env_key=LABCRON_KEY -c model_providers.orq_labcron.requires_openai_auth=false'
    const resto = '--sandbox workspace-write --ask-for-approval on-request'
    // Sin --profile: Codex >= 0.134 lo rechaza si config.toml aún tiene [profiles.labcron].
    expect(codexCommand(S1, false, url)).toBe(`codex resume ${S1} ${proveedor} -m auto:smart ${resto}`)
    expect(codexCommand(S1, true, url)).toBe(`codex resume ${S1} ${proveedor} -m auto:codex-primero ${resto}`)
  })
})
