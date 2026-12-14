import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { archivosDeRespuesta, guardarAdjunto, listarSkills, mensajeParaCodex, rutaPermitida, rutasEnTexto } from '../../lib/chat-agente-archivos.js';

describe('chat agente: skills, adjuntos y archivos', () => {
  it('lista las skills con nombre y descripción', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-'));
    const crear = (carpeta: string, texto: string) => {
      fs.mkdirSync(path.join(home, '.claude', 'skills', carpeta), { recursive: true });
      fs.writeFileSync(path.join(home, '.claude', 'skills', carpeta, 'SKILL.md'), texto);
    };
    crear('crear-noticias', '---\nname: crear-noticias\ndescription: Crea noticias verificadas.\n---\n# x');
    crear('sin-skill-md', '');
    fs.rmSync(path.join(home, '.claude', 'skills', 'sin-skill-md', 'SKILL.md'));
    crear('plantilla', '---\nname: {{NOMBRE}}\n---');
    expect(listarSkills(home, false)).toEqual([{ nombre: 'crear-noticias', descripcion: 'Crea noticias verificadas.' }]);
    expect(listarSkills(home, true)).toEqual([]);
    fs.rmSync(home, { recursive: true, force: true });
  });

  it('traduce /skill a $skill solo para skills que existen', () => {
    const skills = [{ nombre: 'disenar-posts', descripcion: '' }];
    expect(mensajeParaCodex('/disenar-posts como este pin', skills)).toBe('Usa la skill $disenar-posts. como este pin');
    expect(mensajeParaCodex('/otra cosa', skills)).toBe('/otra cosa');
  });

  it('guarda adjuntos, encuentra rutas y solo permite las de las raíces', () => {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'proy-'));
    const ruta = guardarAdjunto('../foto mía?.png', Buffer.from('x'), path.join(raiz, 'adj'));
    expect(path.basename(ruta)).toMatch(/^\d+-foto m_a_\.png$/);
    const fuera = path.join(os.tmpdir(), `fuera-${Date.now()}.png`);
    fs.writeFileSync(fuera, 'x');
    const texto = `Listo: guardé la portada en ${ruta} y también ${fuera}. Ver C:\\no\\existe.pdf`;
    expect(rutasEnTexto('Mira C:\\a\\b.png, /tmp/c.mp4 y d.txt')).toEqual(['C:\\a\\b.png', '/tmp/c.mp4']);
    expect(archivosDeRespuesta([texto], [raiz])).toEqual([fs.realpathSync(ruta)]);
    expect(rutaPermitida(path.join(raiz, '..', path.basename(fuera)), [raiz])).toBeUndefined();
    fs.rmSync(raiz, { recursive: true, force: true });
    fs.rmSync(fuera, { force: true });
  });
});