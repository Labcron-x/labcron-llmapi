import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parseEnv } from 'node:util';

const comandos = { claude: 'claude', labcron: 'claude-labcron', codex: 'codex', 'codex-api': 'codex' } as const;
const instruccion = 'orquestar-agentes Lee docs/agentes/ESTADO.md y continúa con el siguiente paso.';
const variableKey = 'ORQ_OPENAI_API_KEY';
const rutaConfig = (home: string) => path.join(home, '.config', 'orquestar-agentes', 'config');
const opcionesApi = [
  '--no-daemon',
  '-c', 'model_provider=orq_openai_api',
  '-c', 'model_providers.orq_openai_api.name=OpenAI',
  '-c', 'model_providers.orq_openai_api.base_url=https://api.openai.com/v1',
  '-c', 'model_providers.orq_openai_api.env_key=ORQ_OPENAI_API_KEY',
  '-c', 'model_providers.orq_openai_api.requires_openai_auth=false',
];

type Modo = keyof typeof comandos;

export function modoOrquestador(value: unknown): value is Modo {
  return typeof value === 'string' && Object.hasOwn(comandos, value);
}

export function leerKeyCodex(home: string): string | undefined {
  try {
    return parseEnv(fs.readFileSync(rutaConfig(home), 'utf8'))[variableKey]?.trim() || undefined;
  } catch { return undefined; }
}

export function carpetasOrquestador(home: string, sesiones: { cwd: string }[]): string[] {
  const raiz = path.join(home, 'proyectos');
  let proyectos: string[] = [];
  try { proyectos = fs.readdirSync(raiz).map(nombre => path.join(raiz, nombre)); } catch { /* Carpeta opcional. */ }
  const carpetas = new Map<string, string>();
  for (const cwd of [...proyectos, ...sesiones.map(s => s.cwd)]) {
    if (carpetas.size === 50) break;
    if (!path.isAbsolute(cwd)) continue;
    try {
      const real = fs.realpathSync(cwd);
      if (fs.statSync(real).isDirectory() && !carpetas.has(real)) carpetas.set(real, cwd);
    } catch { /* Carpeta eliminada o inaccesible. */ }
  }
  return [...carpetas.values()];
}

const citarSh = (arg: string) => "'" + arg.replaceAll("'", "'\\''") + "'";

export function comandoTerminal(
  modo: Modo, continuar: boolean, cwd: string, home: string, plataforma = process.platform, sesion?: string,
) {
  const codex = modo === 'codex' || modo === 'codex-api';
  const args = codex
    ? [...(modo === 'codex-api' ? opcionesApi : []), ...(continuar ? ['resume', sesion ?? '--last'] : ['$' + instruccion])]
    : [...(continuar ? ['--continue'] : []), '/' + instruccion];
  const cmd = comandos[modo];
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
    const entorno = modo === 'codex-api'
      ? `${variableKey}="$(${[process.execPath, '-e', leerKey, rutaConfig(home)].map(citarSh).join(' ')})" `
      : '';
    const script = `cd ${citarSh(cwd)} && ${entorno}${[cmd, ...args].map(citarSh).join(' ')}`;
    const linea = '/bin/sh -c ' + citarSh(script);
    return { file: 'osascript', args: ['-e', `tell application "Terminal" to do script ${JSON.stringify(linea)}`] };
  }
  return { file: 'x-terminal-emulator', args: ['-e', cmd, ...args] };
}

export function abrirTerminal(modo: Modo, continuar: boolean, cwd: string, home: string, key?: string, sesion?: string): Promise<void> {
  const comando = comandoTerminal(modo, continuar, cwd, home, process.platform, sesion);
  return new Promise((resolve, reject) => {
    const child = spawn(comando.file, comando.args, {
      cwd,
      env: {
        ...process.env,
        ...(key && { [variableKey]: key }),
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
