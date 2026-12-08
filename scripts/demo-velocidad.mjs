#!/usr/bin/env node
// Ejemplo de uso del monitor de Velocidad (Arranque): genera actividad real para ver moverse las líneas.
//   node scripts/demo-velocidad.mjs [router|strata|ambos] [segundos=60]
// router: POST $LABCRON_URL/v1/chat/completions (modelo auto) con LABCRON_KEY (entorno o ~/.config/orquestar-agentes/config).
// strata: directo a Strata (STRATA_URL/STRATA_KEY, o el arranque más reciente de %LOCALAPPDATA%/Strata/launch).
// ambos: alterna. Nunca imprime las claves.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const [modo = 'ambos', segArg = '60'] = process.argv.slice(2);
const segundos = Number(segArg);
if (!['router', 'strata', 'ambos'].includes(modo) || !(segundos > 0)) {
  console.error('Uso: node scripts/demo-velocidad.mjs [router|strata|ambos] [segundos=60]');
  process.exit(2);
}

const temas = ['los volcanes', 'la historia del café', 'los pulpos', 'las bibliotecas', 'los trenes nocturnos', 'el ajedrez', 'las mareas', 'los faros'];

function claveLabcron() {
  if (process.env.LABCRON_KEY) return process.env.LABCRON_KEY;
  const archivo = join(homedir(), '.config', 'orquestar-agentes', 'config');
  if (!existsSync(archivo)) return null;
  return readFileSync(archivo, 'utf8').match(/^LABCRON_KEY="?([^"\s]+)"?/m)?.[1] ?? null;
}

function conexionStrata() {
  if (process.env.STRATA_URL) return { url: process.env.STRATA_URL.replace(/\/+$/, '').replace(/\/v1$/, ''), clave: process.env.STRATA_KEY ?? '' };
  const dir = join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'Strata', 'launch');
  if (!existsSync(dir)) return null;
  const archivos = readdirSync(dir).filter(f => f.endsWith('.json') && !f.endsWith('.choices.json'))
    .map(f => join(dir, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const f of archivos) {
    try {
      const j = JSON.parse(readFileSync(f, 'utf8'));
      if (j.api_key && j.port) return { url: `http://127.0.0.1:${j.port}`, clave: process.env.STRATA_KEY ?? j.api_key };
    } catch { /* archivo a medio escribir: siguiente */ }
  }
  return null;
}

async function pedir(url, clave, modelo) {
  const tema = temas[Math.floor(Math.random() * temas.length)];
  const inicio = Date.now();
  const res = await fetch(`${url}/v1/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modelo, stream: false, max_tokens: 300, messages: [{ role: 'user', content: `Escribe un párrafo de 150 palabras sobre ${tema}.` }] }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  const datos = await res.json();
  const salida = datos.usage?.completion_tokens ?? datos.usage?.output_tokens ?? 0;
  const s = (Date.now() - inicio) / 1000;
  return { salida, tokS: Math.round((salida / s) * 10) / 10, modelo: datos.model ?? modelo };
}

const destinos = [];
if (modo !== 'strata') {
  const clave = claveLabcron();
  if (!clave) { console.error('Falta LABCRON_KEY (entorno o ~/.config/orquestar-agentes/config).'); process.exit(1); }
  destinos.push({ nombre: 'router', url: (process.env.LABCRON_URL ?? 'http://localhost:3001').replace(/\/+$/, ''), clave, modelo: 'auto' });
}
if (modo !== 'router') {
  const c = conexionStrata();
  if (!c) { console.error('Strata no encontrado: enciéndelo en Modelos locales o define STRATA_URL/STRATA_KEY.'); process.exit(1); }
  const res = await fetch(`${c.url}/v1/models`, { headers: { Authorization: `Bearer ${c.clave}` }, signal: AbortSignal.timeout(5000) }).catch(() => null);
  const modelo = res?.ok ? (await res.json()).data?.[0]?.id : null;
  if (!modelo) { console.error(`Strata no responde en ${c.url}: ¿está encendido?`); process.exit(1); }
  destinos.push({ nombre: 'strata', url: c.url, clave: c.clave, modelo });
}

console.log(`Generando actividad (${modo}) durante ${segundos} s. Mira Arranque → Velocidad: la línea sube con cada respuesta y vuelve a 0 al terminar.`);
const fin = Date.now() + segundos * 1000;
for (let i = 0; Date.now() < fin; i++) {
  const d = destinos[i % destinos.length];
  try {
    const r = await pedir(d.url, d.clave, d.modelo);
    console.log(`[${d.nombre}] ${r.modelo}: ${r.salida} tokens · ${r.tokS} t/s`);
  } catch (e) {
    console.error(`[${d.nombre}] error: ${e instanceof Error ? e.message : String(e)}`);
  }
}
console.log('Listo. En unos segundos las líneas vuelven a 0.');
