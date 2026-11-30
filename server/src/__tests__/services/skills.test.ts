import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

let tmp: string;
let claudeDir: string;
let eccDir: string;

async function writeSkill(dir: string, name: string, description: string) {
  const skillDir = path.join(dir, name);
  await fs.mkdir(skillDir, { recursive: true });
  await fs.writeFile(path.join(skillDir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`, 'utf8');
}

async function writeMarkdown(dir: string, name: string, content: string) {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${name}.md`), content, 'utf8');
}

async function writeAgent(dir: string, name: string, description: string) {
  await writeMarkdown(dir, name, `---\ndescription: ${description}\n---\n\nBody\n`);
}

async function writeCatalogo(catalogo: Record<string, unknown>) {
  const archivo = path.join(tmp, 'skills-catalogo.json');
  await fs.writeFile(archivo, JSON.stringify(catalogo), 'utf8');
  process.env.LABCRON_SKILLS_CATALOGO = archivo;
}

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'labcron-skills-'));
  claudeDir = path.join(tmp, 'claude');
  eccDir = path.join(tmp, 'ecc');
  process.env.LABCRON_CLAUDE_DIR = claudeDir;
  process.env.LABCRON_ECC_DIR = eccDir;
  await fs.mkdir(path.join(claudeDir, 'skills'), { recursive: true });
  await fs.mkdir(path.join(claudeDir, 'agents'), { recursive: true });
  await fs.mkdir(path.join(claudeDir, 'commands'), { recursive: true });
});

afterEach(async () => {
  delete process.env.LABCRON_CLAUDE_DIR;
  delete process.env.LABCRON_ECC_DIR;
  delete process.env.LABCRON_SKILLS_CATALOGO;
  vi.resetModules();
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('skills service', () => {
  it('lista skills/agents con tokens, fuente y estado', async () => {
    await writeSkill(path.join(claudeDir, 'skills'), 'orquestar-agentes', 'Orquesta agentes');
    await writeSkill(path.join(eccDir, 'skills'), 'ecc-skill', 'Desde ECC');
    await writeAgent(path.join(claudeDir, 'agents'), 'mi-agente', 'Agente propio');
    await writeAgent(path.join(eccDir, 'agents'), 'ecc-agent', 'Agente ECC');

    const { listSkills } = await import('../../services/skills.js');
    const res = await listSkills();

    const orch = res.items.find(i => i.nombre === 'orquestar-agentes');
    expect(orch).toMatchObject({ tipo: 'skill', activa: true, protegida: true, fuente: 'orquestador' });
    expect(orch!.tokens).toBe(Math.ceil(('orquestar-agentes' + 'Orquesta agentes').length / 4));

    const eccSkill = res.items.find(i => i.nombre === 'ecc-skill');
    expect(eccSkill).toMatchObject({ tipo: 'skill', activa: false, fuente: 'ecc' });

    const agent = res.items.find(i => i.nombre === 'mi-agente');
    expect(agent).toMatchObject({ tipo: 'agente', activa: true, fuente: 'propia' });

    const eccAgent = res.items.find(i => i.nombre === 'ecc-agent');
    expect(eccAgent).toMatchObject({ tipo: 'agente', activa: false, fuente: 'ecc' });

    expect(res.totalActivosTokens).toBe(
      res.items.filter(i => i.activa).reduce((s, i) => s + i.tokens, 0),
    );
  });

  it('activa skill desde ECC copiando al directorio activo', async () => {
    await writeSkill(path.join(eccDir, 'skills'), 'ecc-skill', 'Desde ECC');
    const { toggleSkill, listSkills } = await import('../../services/skills.js');

    const item = await toggleSkill('skill', 'ecc-skill', true);
    expect(item).toMatchObject({ nombre: 'ecc-skill', activa: true, fuente: 'ecc' });
    await expect(fs.stat(path.join(claudeDir, 'skills', 'ecc-skill', 'SKILL.md'))).resolves.toBeTruthy();

    const list = await listSkills();
    expect(list.items.find(i => i.nombre === 'ecc-skill')?.activa).toBe(true);
  });

  it('desactiva skill moviéndola a skills-desactivadas', async () => {
    await writeSkill(path.join(claudeDir, 'skills'), 'mi-skill', 'Propia');
    const { toggleSkill } = await import('../../services/skills.js');

    const item = await toggleSkill('skill', 'mi-skill', false);
    expect(item.activa).toBe(false);
    await expect(fs.stat(path.join(claudeDir, 'skills-desactivadas', 'mi-skill', 'SKILL.md'))).resolves.toBeTruthy();
    await expect(fs.stat(path.join(claudeDir, 'skills', 'mi-skill'))).rejects.toBeTruthy();
  });

  it('rechaza path traversal', async () => {
    const { toggleSkill } = await import('../../services/skills.js');
    await expect(toggleSkill('skill', '../evil', true)).rejects.toMatchObject({ status: 400 });
    await expect(toggleSkill('agente', 'foo/bar', true)).rejects.toMatchObject({ status: 400 });
    await expect(toggleSkill('skill', 'a/b', true)).rejects.toMatchObject({ status: 400 });
  });

  it('rechaza desactivar skill protegida', async () => {
    await writeSkill(path.join(claudeDir, 'skills'), 'orquestar-agentes', 'Orquesta');
    const { toggleSkill } = await import('../../services/skills.js');
    await expect(toggleSkill('skill', 'orquestar-agentes', false)).rejects.toMatchObject({ status: 403 });
  });

  it('activa comando desde ECC copiando al directorio activo', async () => {
    await writeMarkdown(path.join(eccDir, 'commands'), 'mi-comando', '---\ndescription: Comando ECC\n---\n\nBody\n');
    const { toggleSkill } = await import('../../services/skills.js');

    const item = await toggleSkill('comando', 'mi-comando', true);
    expect(item).toMatchObject({
      tipo: 'comando', nombre: 'mi-comando', uso: '/mi-comando', activa: true, fuente: 'ecc',
    });
    await expect(fs.stat(path.join(claudeDir, 'commands', 'mi-comando.md'))).resolves.toBeTruthy();
  });

  it('desactiva comando moviéndolo a commands-desactivados', async () => {
    await writeMarkdown(path.join(claudeDir, 'commands'), 'mi-comando', '---\ndescription: Comando propio\n---\n\nBody\n');
    const { toggleSkill } = await import('../../services/skills.js');

    const item = await toggleSkill('comando', 'mi-comando', false);
    expect(item).toMatchObject({ tipo: 'comando', uso: '/mi-comando', activa: false });
    await expect(fs.stat(path.join(claudeDir, 'commands-desactivados', 'mi-comando.md'))).resolves.toBeTruthy();
    await expect(fs.stat(path.join(claudeDir, 'commands', 'mi-comando.md'))).rejects.toBeTruthy();
  });

  it('lista comandos con descripción por fallback de primera línea sin #', async () => {
    await writeMarkdown(
      path.join(claudeDir, 'commands'),
      'mi-comando',
      '# Título\n\n  Primera línea útil  \nSegunda línea\n',
    );
    const { listSkills } = await import('../../services/skills.js');

    const res = await listSkills();
    expect(res.items).toContainEqual(expect.objectContaining({
      tipo: 'comando', nombre: 'mi-comando', descripcion: 'Primera línea útil', uso: '/mi-comando', activa: true,
    }));
  });

  it('no bloquea desactivar un comando con nombre protegido de skills', async () => {
    await writeMarkdown(path.join(claudeDir, 'commands'), 'orquestar-agentes', '---\ndescription: Comando\n---\n\nBody\n');
    const { toggleSkill } = await import('../../services/skills.js');

    const item = await toggleSkill('comando', 'orquestar-agentes', false);
    expect(item).toMatchObject({ tipo: 'comando', nombre: 'orquestar-agentes', activa: false, protegida: false });
  });

  it('aplica descripción en español y categoría desde el catálogo', async () => {
    await writeSkill(path.join(claudeDir, 'skills'), 'mi-skill', 'Propia');
    await writeAgent(path.join(eccDir, 'agents'), 'ecc-agent', 'Agente ECC');
    await writeCatalogo({
      'skill:mi-skill': { es: 'Hace cosas útiles', categoria: 'desarrollo' },
      'agente:ecc-agent': { es: 'Agente de ECC', categoria: 'ia' },
    });
    const { listSkills } = await import('../../services/skills.js');

    const res = await listSkills();
    expect(res.items.find(i => i.nombre === 'mi-skill')).toMatchObject({
      descripcionEs: 'Hace cosas útiles', categoria: 'desarrollo', descripcion: 'Propia', fuente: 'propia',
    });
    expect(res.items.find(i => i.nombre === 'ecc-agent')).toMatchObject({
      descripcionEs: 'Agente de ECC', categoria: 'ia', fuente: 'ecc',
    });
  });

  it('usa undefined y otros para items sin entrada en el catálogo', async () => {
    await writeSkill(path.join(claudeDir, 'skills'), 'sin-entrada', 'Propia');
    await writeCatalogo({});
    const { listSkills } = await import('../../services/skills.js');

    const res = await listSkills();
    const item = res.items.find(i => i.nombre === 'sin-entrada');
    expect(item?.descripcionEs).toBeUndefined();
    expect(item).toMatchObject({ categoria: 'otros' });
  });

  it('cae a otros cuando la categoría del catálogo no es válida', async () => {
    await writeSkill(path.join(claudeDir, 'skills'), 'cat-invalida', 'Propia');
    await writeCatalogo({
      'skill:cat-invalida': { es: 'Texto en español', categoria: 'no-existe' },
    });
    const { listSkills } = await import('../../services/skills.js');

    const res = await listSkills();
    const item = res.items.find(i => i.nombre === 'cat-invalida');
    expect(item?.descripcionEs).toBe('Texto en español');
    expect(item?.categoria).toBe('otros');
  });
});
