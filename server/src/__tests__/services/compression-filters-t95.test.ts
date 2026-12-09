import { describe, it, expect } from 'vitest';
import { BUILTIN_FILTERS } from '../../services/compression/engines/filter-definitions.js';

// T95: reglas nuevas de compresión (pip, maven/gradle) y líneas `index` de git diff.
const rule = (id: string) => {
  const r = BUILTIN_FILTERS.find(f => f.id === id);
  if (!r) throw new Error(`sin regla ${id}`);
  return r;
};
const drops = (id: string, line: string) => rule(id).dropLines.some(d => new RegExp(d.pattern).test(line));
const detects = (id: string, text: string) => (rule(id).detect.content ?? []).some(p => new RegExp(p, 'm').test(text));

describe('filtros de compresión T95', () => {
  it('git diff quita las líneas index y deja el resto', () => {
    expect(drops('git-diff', 'index 3f2a1b9..8c4d2e7 100644')).toBe(true);
    expect(drops('git-diff', 'index 3f2a1b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a..8c4d2e7 100644')).toBe(true);
    expect(drops('git-diff', '+index de algo en el código')).toBe(false);
    expect(drops('git-diff', '@@ -1,3 +1,4 @@')).toBe(false);
  });

  it('pip: detecta la instalación y quita el ruido de descarga', () => {
    expect(detects('pip-install', 'Collecting requests\n  Downloading requests-2.32.3-py3-none-any.whl')).toBe(true);
    expect(drops('pip-install', '  Downloading requests-2.32.3-py3-none-any.whl (64 kB)')).toBe(true);
    expect(drops('pip-install', 'Requirement already satisfied: idna in ./venv')).toBe(true);
    expect(drops('pip-install', 'Successfully installed requests-2.32.3')).toBe(false);
    expect(drops('pip-install', 'ERROR: No matching distribution found')).toBe(false);
  });

  it('maven/gradle: quita descargas, separadores y tareas sin trabajo; deja errores', () => {
    expect(detects('maven-gradle', '[INFO] Scanning for projects...')).toBe(true);
    expect(detects('maven-gradle', '> Task :app:compileJava')).toBe(true);
    expect(drops('maven-gradle', '[INFO] Downloading from central: https://repo.maven.apache.org/x.pom')).toBe(true);
    expect(drops('maven-gradle', '[INFO] ------------------------------------------------------------------------')).toBe(true);
    expect(drops('maven-gradle', '> Task :app:processResources UP-TO-DATE')).toBe(true);
    expect(drops('maven-gradle', '> Task :app:compileJava FAILED')).toBe(false);
    expect(drops('maven-gradle', '[ERROR] Failed to execute goal')).toBe(false);
    expect(drops('maven-gradle', '[INFO] BUILD FAILURE')).toBe(false);
  });
});
