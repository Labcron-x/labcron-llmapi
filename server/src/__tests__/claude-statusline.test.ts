import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { comandoStatusLine, conectarStatusLineClaude, leerStatusLineClaude } from '../lib/claude-statusline.js';

let home: string;
const settings = () => path.join(home, '.claude', 'settings.json');
const escribir = (contenido: string) => {
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(settings(), contenido);
};

beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'statusline-')); });
afterEach(() => { fs.rmSync(home, { recursive: true, force: true }); });

describe('statusLine de límites de Claude', () => {
  it('el comando apunta al script del repo con barras normales y comillas', () => {
    const { command, script } = comandoStatusLine();
    expect(fs.existsSync(script)).toBe(true);
    expect(command).not.toContain('\\');
    expect(command).toMatch(/^".+" ".+claude-limites-statusline\.mjs"$/);
  });

  it('sin settings.json: lo crea con la statusLine', () => {
    expect(leerStatusLineClaude(home)).toBe('ninguna');
    expect(conectarStatusLineClaude(home)).toEqual({ estado: 200, statusLine: 'conectada' });
    expect(JSON.parse(fs.readFileSync(settings(), 'utf8')).statusLine.type).toBe('command');
    expect(leerStatusLineClaude(home)).toBe('conectada');
    expect(fs.existsSync(settings() + '.antes-de-labcron')).toBe(false);
  });

  it('conserva las demás claves, guarda una copia y es idempotente', () => {
    const original = JSON.stringify({ model: 'opus', hooks: { Stop: [] } });
    escribir(original);
    expect(conectarStatusLineClaude(home).estado).toBe(200);
    const nuevo = JSON.parse(fs.readFileSync(settings(), 'utf8'));
    expect(nuevo.model).toBe('opus');
    expect(nuevo.hooks).toEqual({ Stop: [] });
    expect(fs.readFileSync(settings() + '.antes-de-labcron', 'utf8')).toBe(original);
    const antes = fs.readFileSync(settings(), 'utf8');
    expect(conectarStatusLineClaude(home)).toEqual({ estado: 200, statusLine: 'conectada' });
    expect(fs.readFileSync(settings(), 'utf8')).toBe(antes);
    expect(fs.readdirSync(path.join(home, '.claude')).filter(f => f.endsWith('.tmp'))).toEqual([]);
  });

  it('no pisa una statusLine ajena (409)', () => {
    const ajena = JSON.stringify({ statusLine: { type: 'command', command: 'mi-script.sh' } });
    escribir(ajena);
    expect(leerStatusLineClaude(home)).toBe('otra');
    expect(conectarStatusLineClaude(home)).toMatchObject({ estado: 409, statusLine: 'otra' });
    expect(fs.readFileSync(settings(), 'utf8')).toBe(ajena);
  });

  it('JSON inválido o que no es objeto: 422 sin tocar nada', () => {
    for (const contenido of ['{ roto', '[1, 2]', '"texto"']) {
      escribir(contenido);
      expect(conectarStatusLineClaude(home).estado).toBe(422);
      expect(fs.readFileSync(settings(), 'utf8')).toBe(contenido);
    }
  });
});
