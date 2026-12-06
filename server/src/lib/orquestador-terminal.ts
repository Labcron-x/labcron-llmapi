import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parseEnv } from 'node:util';

const comandos = { claude: 'claude', labcron: 'claude-labcron', codex: 'codex', 'codex-api': 'codex' } as const;
const tarea = ' Lee docs/agentes/ESTADO.md y continúa con el siguiente paso.';
const variableKey = 'ORQ_OPENAI_API_KEY';
const rutaConfig = (home: string) => path.join(home, '.config', 'orquestar-agentes', 'config');
const opcionesProveedorCodex = (id: string, nombre: string, url: string, clave: string) => [
  '--no-daemon',
  '-c', `model_provider=${id}`,
  '-c', `model_providers.${id}.name=${nombre}`,
  '-c', `model_providers.${id}.base_url=${url}`,
  '-c', `model_providers.${id}.env_key=${clave}`,
  '-c', `model_providers.${id}.requires_openai_auth=false`,
];
const opcionesApi = opcionesProveedorCodex('orq_openai_api', 'OpenAI', 'https://api.openai.com/v1', variableKey);

type Modo = keyof typeof comandos;
type RutaLabcron = { url: string; modelo: string; clave: string; seguir?: boolean };

export function modoOrquestador(value: unknown): value is Modo {
  return typeof value === 'string' && Object.hasOwn(comandos, value);
}

export function leerKeyCodex(home: string): string | undefined {
  try {
    return parseEnv(fs.readFileSync(rutaConfig(home), 'utf8'))[variableKey]?.trim() || undefined;
  } catch { return undefined; }
}

const rutaConsultas = (home: string) => path.join(home, '.labcron', 'consultas');

/** Carpeta de las consultas sin proyecto; la crea si falta. */
export function carpetaConsultas(home: string): string {
  const carpeta = rutaConsultas(home);
  fs.mkdirSync(carpeta, { recursive: true });
  return carpeta;
}

export function carpetasOrquestador(home: string, sesiones: { cwd: string }[]): string[] {
  const raiz = path.join(home, 'proyectos');
  let consultas = rutaConsultas(home);
  try { consultas = fs.realpathSync(consultas); } catch { /* Todavía no existe. */ }
  let proyectos: string[] = [];
  try { proyectos = fs.readdirSync(raiz).map(nombre => path.join(raiz, nombre)); } catch { /* Carpeta opcional. */ }
  const carpetas = new Map<string, string>();
  for (const cwd of [...proyectos, ...sesiones.map(s => s.cwd)]) {
    if (carpetas.size === 50) break;
    if (!path.isAbsolute(cwd)) continue;
    try {
      const real = fs.realpathSync(cwd);
      // path.relative compara sin mayúsculas en Windows.
      if (fs.statSync(real).isDirectory() && !carpetas.has(real) && path.relative(consultas, real) !== '') carpetas.set(real, cwd);
    } catch { /* Carpeta eliminada o inaccesible. */ }
  }
  return [...carpetas.values()];
}

const citarSh = (arg: string) => "'" + arg.replaceAll("'", "'\\''") + "'";

function entornoLabcron(codex: boolean, ruta: RutaLabcron): Record<string, string> {
  return codex ? { LABCRON_KEY: ruta.clave } : {
    ANTHROPIC_BASE_URL: ruta.url,
    ANTHROPIC_AUTH_TOKEN: ruta.clave,
    ANTHROPIC_API_KEY: '',
  };
}

export function comandoTerminal(
  modo: Modo, continuar: boolean, cwd: string, home: string, esConsulta = false, plataforma = process.platform, sesion?: string, ruta?: RutaLabcron,
) {
  const codex = modo === 'codex' || modo === 'codex-api';
  const opcionesCodex = ruta
    ? [...opcionesProveedorCodex('orq_labcron', 'Labcron', ruta.url + '/v1', 'LABCRON_KEY'), '-m', ruta.modelo]
    : modo === 'codex-api' ? opcionesApi : [];
  // En Codex la skill se llama orquestar-codex. Una consulta nueva arranca con la skill sola, sin tarea.
  const orden = (codex ? '$orquestar-codex' : '/orquestar-agentes') + (esConsulta ? '' : tarea);
  const args = codex
    ? [...opcionesCodex, ...(ruta?.seguir ? ['--sandbox', 'workspace-write', '--ask-for-approval', 'on-request'] : []),
      ...(continuar ? ['resume', sesion ?? '--last'] : [orden])]
    : [...(ruta ? ['--model', ruta.modelo] : []),
      ...(sesion ? ['--resume', sesion] : [...(continuar ? ['--continue'] : []), orden])];
  const cmd = ruta && modo === 'labcron' ? 'claude' : comandos[modo];
  if (plataforma === 'win32') {
    const linea = [cmd, ...args.map(arg => arg.includes(' ') ? '"' + arg + '"' : arg)].join(' ');
    return {
      file: 'cmd.exe',
      args: ['/d', '/c', 'start', '"Labcron Orquestador"', 'cmd.exe', '/d', '/k', linea],
      windowsVerbatimArguments: true,
    };
  }
  if (plataforma === 'darwin') {
    // Terminal.app ejecuta el script en su propio entorno. Cargar la clave al
    // iniciar su shell mantiene el valor fuera del AppleScript y de los argumentos.
    const leerKey = "process.stdout.write(require('node:util').parseEnv(require('node:fs').readFileSync(process.argv[1], 'utf8')).ORQ_OPENAI_API_KEY?.trim() || '')";
    const entorno = ruta
      ? Object.entries(entornoLabcron(codex, ruta)).map(([variable, valor]) => `${variable}=${citarSh(valor)} `).join('')
      : modo === 'codex-api'
        ? `${variableKey}="$(${[process.execPath, '-e', leerKey, rutaConfig(home)].map(citarSh).join(' ')})" `
        : '';
    const script = `cd ${citarSh(cwd)} && ${entorno}${[cmd, ...args].map(citarSh).join(' ')}`;
    const linea = '/bin/sh -c ' + citarSh(script);
    return { file: 'osascript', args: ['-e', `tell application "Terminal" to do script ${JSON.stringify(linea)}`] };
  }
  return { file: 'x-terminal-emulator', args: ['-e', cmd, ...args] };
}

export function abrirTerminal(
  modo: Modo, continuar: boolean, cwd: string, home: string, esConsulta = false, key?: string, sesion?: string, ruta?: RutaLabcron,
): Promise<void> {
  const comando = comandoTerminal(modo, continuar, cwd, home, esConsulta, process.platform, sesion, ruta);
  return new Promise((resolve, reject) => {
    const child = spawn(comando.file, comando.args, {
      cwd,
      env: {
        ...process.env,
        ...(key && { [variableKey]: key }),
        ...(ruta && entornoLabcron(modo === 'codex' || modo === 'codex-api', ruta)),
        ...(process.platform === 'win32' && { NoDefaultCurrentDirectoryInExePath: '1' }),
      },
      detached: true,
      stdio: 'ignore',
      windowsVerbatimArguments: comando.windowsVerbatimArguments,
    });
    child.once('error', reject);
    if (process.platform === 'win32' || process.platform === 'darwin') {
      child.once('exit', code => code === 0 ? resolve() : reject(new Error('No se pudo abrir la terminal.')));
    } else {
      child.once('spawn', resolve);
    }
    child.unref();
  });
}
