// Actualiza server/src/data/benchmarks-modelos.json con datos públicos de LMArena y LiveBench.
// Node 20+, fetch nativo, sin dependencias. Uso: node server/scripts/actualizar-benchmarks.mjs
import fs from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';

const TIMEOUT_MS = 30000;

// Normaliza un nombre de modelo (id de catálogo o nombre de fuente) para emparejarlos.
// Reglas: minúsculas; quita todo hasta la última '/'; quita ':free' y ':<tamaño>';
// '_' y espacios a '-'; 'v3p3'→'3.3'; quita al final (repetidamente) sufijos y fechas.
export function normalizar(nombre) {
  let n = String(nombre ?? '').toLowerCase();

  // 2. quita todo hasta la última '/' (prefijos de organización/ruta)
  const slash = n.lastIndexOf('/');
  if (slash !== -1) n = n.slice(slash + 1);

  // 3. quita sufijos ':free' y ':<tamaño>' (':480b', ':675b')
  n = n.replace(/:(free|\d.*)$/, '');

  // 4. cambia '_' y espacios por '-'
  n = n.replace(/_+/g, '-').replace(/ +/g, '-');

  // 5. convierte 'v3p3' → '3.3' (llama-v3p3 → llama-3.3)
  n = n.replace(/v?(\d+)p(\d+)/g, '$1.$2');

  // 6. quita al final, repetidamente, sufijos y fechas
  const SUFFIXES = ['instruct', 'it', 'chat', 'versatile', 'latest', 'preview', 'exp', 'thinking', 'reasoning', 'v1'];
  let prev;
  do {
    prev = n;
    for (const s of SUFFIXES) {
      const suf = '-' + s;
      if (n.endsWith(suf) && n.length > suf.length) {
        n = n.slice(0, -suf.length);
      }
    }
    n = n.replace(/-\d{4}-\d{2}-\d{2}$/, ''); // -AAAA-MM-DD
    n = n.replace(/-\d{8}$/, '');               // -AAAAMMDD
    n = n.replace(/-\d{4}$/, '');               // -MMDD (4 dígitos)
  } while (n !== prev);

  return n.replace(/^-+|-+$/g, '');
}

async function fetchJSON(url) {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function fetchText(url) {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

// LMArena: recorre páginas de la API de Hugging Face datasets-server, solo category=overall.
async function fetchLMArena() {
  const map = new Map();
  let offset = 0;
  let total = null;
  for (;;) {
    const url =
      'https://datasets-server.huggingface.co/rows?dataset=lmarena-ai/leaderboard-dataset' +
      `&config=text_style_control&split=latest&offset=${offset}&length=100`;
    const result = await fetchJSON(url);
    if (!result || !Array.isArray(result.rows) || result.rows.length === 0) break;
    total = total ?? result.num_rows_total ?? 0;
    for (const r of result.rows) {
      const row = r.row;
      if (row.category !== 'overall' || typeof row.rating !== 'number') continue;
      const norm = normalizar(row.model_name);
      if (!norm) continue;
      const prev = map.get(norm);
      if (!prev || prev.rating < row.rating) map.set(norm, { rating: row.rating, name: row.model_name });
    }
    offset += result.rows.length;
    if (total && offset >= total) break;
  }
  return map;
}

// LiveBench: el CSV más reciente del repo (table_YYYY_MM_DD.csv); livebench = promedio de columnas numéricas.
async function fetchLiveBench() {
  const listing = await fetchJSON('https://api.github.com/repos/LiveBench/livebench.github.io/contents/public');
  if (!Array.isArray(listing)) return new Map();
  const tables = listing
    .filter(f => /^table_\d{4}_\d{2}_\d{2}\.csv$/.test(f.name))
    .map(f => ({ name: f.name, date: f.name.replace(/^table_/, '').replace(/\.csv$/, '') }))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (tables.length === 0) return new Map();
  const latest = tables[tables.length - 1];
  const csv = await fetchText(`https://raw.githubusercontent.com/LiveBench/livebench.github.io/main/public/${latest.name}`);
  const map = new Map();
  if (!csv) return map;
  const lines = csv.trim().split('\n');
  const header = lines[0].split(',');
  const modelIdx = header.indexOf('model');
  if (modelIdx < 0) return map;
  const numIdx = header.map((h, i) => (h !== 'model' ? i : -1)).filter(i => i >= 0);
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    let sum = 0, count = 0;
    for (const idx of numIdx) {
      const v = parseFloat(cols[idx]);
      if (!Number.isNaN(v)) { sum += v; count++; }
    }
    if (count === 0) continue;
    const norm = normalizar(cols[modelIdx]);
    if (!norm) continue;
    const score = sum / count;
    const prev = map.get(norm);
    if (!prev || prev.score < score) map.set(norm, { score, name: cols[modelIdx] });
  }
  return map;
}

function walkFiles(dir, acc = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name === '__tests__') continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, acc);
    else if (/\.(ts|js|mjs)$/.test(e.name)) acc.push(p);
  }
  return acc;
}

// Extrae model_id del catálogo: filas de array ['platform','model_id',...] solo en archivos que
// insertan en la tabla `models` (migraciones + catálogos de proveedores). Evita listas de voces
// (`media_models` no contiene `INTO models`).
function extractCatalogModelIds() {
  const ids = new Set();
  // Solo filas de modelo reales: ['plataforma','modelo','display',<número>,...]
  const modelArrRe = /\[\s*'([a-z0-9@_\/-]+)'\s*,\s*'([^']+)'\s*,\s*'[^']*'\s*,\s*\d/g;
  const isModelTable = c => /INTO\s+models\b/.test(c);
  const pushMatches = content => {
    if (!isModelTable(content)) return;
    for (const m of content.matchAll(modelArrRe)) ids.add(m[2]);
  };
  let migrations = [];
  try { migrations = fs.readdirSync('server/src/db/migrations'); } catch {}
  for (const f of migrations.filter(x => x.endsWith('.ts'))) {
    try { pushMatches(fs.readFileSync(join('server/src/db/migrations', f), 'utf8')); } catch {}
  }
  for (const f of walkFiles('server/src')) {
    if (f.includes('db/migrations')) continue;
    try {
      pushMatches(fs.readFileSync(f, 'utf8'));
    } catch {}
  }
  return Array.from(ids);
}

async function main() {
  const today = new Date().toISOString().split('T')[0];
  const benchmarkPath = 'server/src/data/benchmarks-modelos.json';
  const existing = JSON.parse(fs.readFileSync(benchmarkPath, 'utf8'));

  console.log('Consultando LMArena (Hugging Face datasets-server)...');
  const lmarena = await fetchLMArena();
  console.log(`  LMArena: ${lmarena.size} modelos únicos (category=overall)`);

  console.log('Consultando LiveBench (GitHub, CSV más reciente)...');
  const livebench = await fetchLiveBench();
  console.log(`  LiveBench: ${livebench.size} modelos únicos`);

  const allNorms = new Set([...lmarena.keys(), ...livebench.keys()]);
  const modelos = Array.from(allNorms)
    .filter(Boolean)
    .map(norm => ({
      patron: norm,
      aa: null,
      arena: lmarena.has(norm) ? Math.round(lmarena.get(norm).rating * 100) / 100 : null,
      livebench: livebench.has(norm) ? Math.round(livebench.get(norm).score * 10) / 10 : null,
    }))
    .sort((a, b) => b.patron.length - a.patron.length || a.patron.localeCompare(b.patron));

  const data = {
    actualizado: today,
    fuentes: existing.fuentes ?? {
      aa: 'https://artificialanalysis.ai/leaderboards/models',
      arena: 'https://lmarena.ai/leaderboard',
      livebench: 'https://livebench.ai',
    },
    modelos,
  };
  fs.writeFileSync(benchmarkPath, JSON.stringify(data, null, 2) + '\n');

  const withArena = modelos.filter(m => m.arena !== null).length;
  const withLivebench = modelos.filter(m => m.livebench !== null).length;

  // Cobertura del catálogo: model_id cubierto si algún patron está contenido en normalizar(model_id).
  const catalogIds = extractCatalogModelIds();
  const patrones = modelos.map(m => m.patron); // ya ordenado de más largo a más corto
  const covered = new Set();
  const notCovered = [];
  for (const mid of catalogIds) {
    const nmid = normalizar(mid);
    const hit = patrones.find(p => p && nmid.includes(p));
    if (hit) covered.add(mid); else notCovered.push(mid);
  }
  notCovered.sort();

  console.log(`Escribiendo ${benchmarkPath}`);
  console.log(`  ${modelos.length} modelos; ${withArena} con arena, ${withLivebench} con livebench (aa siempre null)`);
  console.log(`  Catálogo: ${catalogIds.length} model_id; cubiertos ${covered.size}; sin datos ${notCovered.length}`);

  const familias = ['llama', 'qwen', 'deepseek', 'gemini', 'gpt', 'mistral', 'gemma', 'kimi', 'glm'];
  const famLines = familias.map(f => {
    const inCat = catalogIds.filter(m => m.toLowerCase().includes(f));
    const cov = inCat.filter(m => covered.has(m));
    return `| ${f} | ${inCat.length} | ${cov.length} | ${inCat.length - cov.length} |`;
  });

  const doc = `# Benchmarks de modelos públicos

Fuente de datos para el perfil Default ordenado por capacidad (T64). Guarda, por cada modelo de las
fuentes públicas, su nombre normalizado (\`patron\`) y sus valores. \`aa\` queda **null** siempre
(Artificial Analysis bloquea el acceso: 404 en \`/api/leaderboards\` y protección Cloudflare en la página).

## Cómo actualizar

    node server/scripts/actualizar-benchmarks.mjs

El script:
1. Baja LMArena de la API de Hugging Face (dataset \`lmarena-ai/leaderboard-dataset\`, config
   \`text_style_control\`, split \`latest\`, paginado por 100; solo \`category = overall\`, rating máximo si hay varias filas).
2. Baja el CSV más reciente de LiveBench (\`table_YYYY_MM_DD.csv\` del repo
   \`LiveBench/livebench.github.io\`); \`livebench\` = promedio de sus columnas numéricas.
3. Normaliza cada nombre con \`normalizar()\`, fusiona por el nombre y reescribe
   \`server/src/data/benchmarks-modelos.json\` (orden: \`patron\` más largo primero; en empate usa el rating más alto).

Node 20+ (fetch nativo), sin dependencias, timeout 30 s por petición.

## Reglas de \`normalizar()\`

- Minúsculas.
- Quita todo hasta la última \`/\` (prefijos \`openai/\`, \`meta-llama/\`, \`accounts/fireworks/models/\`, \`@cf/meta/\`).
- Quita \`':free'\` y \`':<tamaño>'\` (p. ej. \`':480b'\`).
- \`_\` y espacios → \`-\`.
- \`v3p3\` → \`3.3\` (y \`llama-v3p3\` → \`llama-3.3\`).
- Al final, repetidamente: \`-instruct\`, \`-it\`, \`-chat\`, \`-versatile\`, \`-latest\`, \`-preview\`, \`-exp\`,
  \`-thinking\`, \`-reasoning\`, fechas \`-AAAAMMDD\` / \`-AAAA-MM-DD\` / \`-MMDD\` y \`-v1\`.

Ejemplos: \`llama-3.3-70b-versatile\`, \`meta-llama/llama-3.3-70b-instruct:free\` y
\`accounts/fireworks/models/llama-v3p3-70b-instruct\` → todos \`llama-3.3-70b\`.

## Estado de esta actualización (${today})

- Modelos guardados: **${modelos.length}**
- Con dato LMArena (arena): **${withArena}**
- Con dato LiveBench (livebench): **${withLivebench}**
- Con dato Artificial Analysis (aa): **0** (fuente bloqueada)

## Cobertura del catálogo

De **${catalogIds.length}** \`model_id\` del catálogo (migraciones \`INSERT INTO models\` + catálogos de
proveedores en \`server/src\`), quedan cubiertos **${covered.size}** (un \`model_id\` está cubierto si algún
\`patron\` está contenido en \`normalizar(model_id)\`; gana el más largo).

Familias más usadas:

| familia | model_id en catálogo | cubiertos | sin datos |
|---------|------:|------:|------:|
${famLines.join('\n')}

### Modelos del catálogo SIN dato en ninguna fuente

${notCovered.length === 0 ? '_Ninguno: todos los model_id del catálogo coinciden con algún patron._' : notCovered.slice(0, 40).map(m => `\`${m}\``).join('\n') + (notCovered.length > 40 ? `\n… y otros ${notCovered.length - 40} más.` : '')}

## Cómo leer el JSON

\`\`\`json
{
  "actualizado": "YYYY-MM-DD",
  "fuentes": { "aa": "<url>", "arena": "<url>", "livebench": "<url>" },
  "modelos": [ { "patron": "llama-3.3-70b", "aa": null, "arena": 1450.5, "livebench": 74.2 } ]
}
\`\`\`

\`arena\` es el puntaje Elo (mayor = mejor). \`livebench\` es el promedio de sus sub-benchmarks (0-100).
`;
  fs.writeFileSync('docs/benchmarks-modelos.md', doc);
  console.log('Escribiendo docs/benchmarks-modelos.md');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => { console.error(e); process.exit(1); });
}
