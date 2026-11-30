import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const skillsModulePath = fileURLToPath(new URL('../server/dist/services/skills.js', import.meta.url));
const catalogoPath = fileURLToPath(new URL('../server/src/data/skills-catalogo.json', import.meta.url));
const { listSkills } = await import(pathToFileURL(skillsModulePath).href);

const CATEGORIAS = [
  ['ahorro', 'Ahorro de tokens y costos'],
  ['desarrollo', 'Desarrollo y código'],
  ['pruebas', 'Pruebas y calidad'],
  ['seguridad', 'Seguridad'],
  ['frontend', 'Frontend y diseño'],
  ['backend', 'Backend, APIs y datos'],
  ['devops', 'DevOps, despliegue e infraestructura'],
  ['ia', 'IA, agentes y LLM'],
  ['docs', 'Documentación y escritura'],
  ['negocio', 'Negocio, marketing y contenido'],
  ['productividad', 'Productividad y flujo de trabajo'],
  ['otros', 'Otros'],
];
const IDS = new Set(CATEGORIAS.map(([id]) => id));
const REFERENCIAS = CATEGORIAS.map(([id, etiqueta]) => `${id}=${etiqueta}`).join(', ');
const TAMANO_LOTE = 20;
const MAX_INTENTOS = 3;

const SYSTEM_PROMPT = [
  'Traduces y categorizas skills de Labcron.',
  'Responde únicamente con un objeto JSON válido, sin texto adicional ni cercas de código.',
  'Conserva cada clave exactamente como aparece en la petición.',
  'Cada valor debe ser {"es":"...","categoria":"<id>"}.',
  'La descripción en español debe ser breve y natural (máximo unos 200 caracteres) y basarse solo en el tipo, el nombre y la descripción recibidos; no inventes información.',
  `Usa solo estos ids de categoría: ${REFERENCIAS}.`,
].join('\n');

function leerCatalogo() {
  if (!existsSync(catalogoPath)) return {};
  const datos = JSON.parse(readFileSync(catalogoPath, 'utf8'));
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw new Error(`Catálogo inválido en ${catalogoPath}`);
  }
  return datos;
}

function escribirCatalogo(catalogo) {
  const ordenado = Object.fromEntries(
    Object.keys(catalogo).sort().map((clave) => [clave, catalogo[clave]]),
  );
  mkdirSync(dirname(catalogoPath), { recursive: true });
  writeFileSync(catalogoPath, `${JSON.stringify(ordenado, null, 2)}\n`, 'utf8');
}

function construirPrompt(lote) {
  const entradas = lote.map((item) => ({
    clave: `${item.tipo}:${item.nombre}`,
    tipo: item.tipo,
    nombre: item.nombre,
    descripcion: item.descripcion || '',
  }));
  return [
    'Devuelve un objeto JSON con exactamente las claves "clave" indicadas y un valor {"es":"...","categoria":"<id>"} para cada una.',
    'No añadas claves, texto introductorio ni cercas de código.',
    JSON.stringify(entradas, null, 2),
  ].join('\n\n');
}

async function pedirTraduccion(lote) {
  const base = (process.env.LABCRON_URL || 'http://localhost:3001').replace(/\/+$/, '');
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.LABCRON_KEY ?? ''}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'auto:balanced',
      temperature: 0,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: construirPrompt(lote) },
      ],
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} al llamar al router`);
  const cuerpo = await res.json();
  const contenido = cuerpo?.choices?.[0]?.message?.content;
  if (typeof contenido !== 'string' || !contenido.trim()) {
    throw new Error('El router no devolvió contenido utilizable');
  }
  return contenido;
}

function parsearRespuesta(contenido) {
  const limpio = contenido
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  let datos;
  try {
    datos = JSON.parse(limpio);
  } catch {
    throw new Error('La respuesta no es JSON válido');
  }
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw new Error('La respuesta no es un objeto JSON');
  }
  return datos;
}

function dormir(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

async function traducirLote(lote) {
  const claves = lote.map((item) => `${item.tipo}:${item.nombre}`);
  let ultimoError;
  for (let intento = 1; intento <= MAX_INTENTOS; intento++) {
    try {
      const datos = parsearRespuesta(await pedirTraduccion(lote));
      const resultado = {};
      const invalidas = [];
      for (const clave of claves) {
        const valor = datos[clave];
        if (
          !valor || typeof valor !== 'object' || Array.isArray(valor)
          || typeof valor.es !== 'string' || !valor.es.trim()
          || typeof valor.categoria !== 'string'
        ) {
          invalidas.push(clave);
          continue;
        }
        resultado[clave] = {
          es: valor.es.trim(),
          categoria: IDS.has(valor.categoria) ? valor.categoria : 'otros',
        };
      }
      if (invalidas.length) {
        throw new Error(`Respuesta incompleta o inválida para: ${invalidas.join(', ')}`);
      }
      return resultado;
    } catch (error) {
      ultimoError = error;
      if (intento < MAX_INTENTOS) await dormir(400 * intento);
    }
  }
  throw new Error(
    `Falló el lote tras ${MAX_INTENTOS} intentos (${claves.join(', ')}): ${ultimoError?.message ?? 'error desconocido'}`,
  );
}

async function main() {
  const todo = process.argv.slice(2).includes('--todo');
  const catalogo = leerCatalogo();
  const lista = await listSkills();
  const items = Array.isArray(lista) ? lista : (lista?.items ?? []);
  const pendientes = items.filter((item) => {
    const clave = `${item.tipo}:${item.nombre}`;
    return todo || !Object.prototype.hasOwnProperty.call(catalogo, clave);
  });

  if (!pendientes.length) {
    console.log('No hay skills pendientes de traducción.');
    return;
  }

  const totalLotes = Math.ceil(pendientes.length / TAMANO_LOTE);
  let procesadas = 0;
  for (let i = 0; i < totalLotes; i++) {
    const lote = pendientes.slice(i * TAMANO_LOTE, (i + 1) * TAMANO_LOTE);
    Object.assign(catalogo, await traducirLote(lote));
    escribirCatalogo(catalogo);
    procesadas += lote.length;
    console.log(`[lote ${i + 1}/${totalLotes}] ${procesadas}/${pendientes.length} traducidas`);
  }
  console.log(`Listo: ${procesadas} traducciones guardadas en ${catalogoPath}`);
}

main().catch((error) => {
  console.error(`Error: ${error?.message ?? String(error)}`);
  process.exitCode = 1;
});
