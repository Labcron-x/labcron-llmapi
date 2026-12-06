import fs from 'fs';
import { URL } from 'url';

const TIMEOUT_MS = 30000;

async function fetchJSON(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchText(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.text();
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function normalizeName(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\-_:]/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function matchesPattern(pattern, sourceName) {
  const p = normalizeName(pattern);
  const s = normalizeName(sourceName);
  if (s.includes(p) || p.includes(s)) return true;
  const pBase = pattern.replace(/:free|-instruct|[-:]\d+(-b|i|--instruct)/gi, '');
  const nBase = normalizeName(pBase);
  return s.includes(nBase) || nBase.includes(s);
}

async function main() {
  const today = new Date().toISOString().split('T')[0];
  
  const benchmarkPath = 'server/src/data/benchmarks-modelos.json';
  if (!fs.existsSync(benchmarkPath)) {
    console.error('No existe', benchmarkPath);
    process.exit(1);
  }
  const data = JSON.parse(fs.readFileSync(benchmarkPath, 'utf8'));
  const models = data.modelos;

  let lmarenaData = [];
  let livebenchData = [];

  console.log('Consultando LMArena...');
  for (let offset = 0; offset < 11320; offset += 100) {
    const result = await fetchJSON(
      `https://datasets-server.huggingface.co/rows?dataset=lmarena-ai/leaderboard-dataset&config=text_style_control&split=latest&offset=${offset}&length=100`
    );
    if (result && result.rows) {
      lmarenaData.push(...result.rows.map(r => r.row));
    }
    if (!result?.partial) break;
  }

  console.log('Consultando LiveBench...');
  const files = await fetchJSON('https://api.github.com/repos/LiveBench/livebench.github.io/contents/public');
  if (files?.find(f => f.name.startsWith('table_2026'))) {
    const csvContent = await fetchText(
      'https://raw.githubusercontent.com/LiveBench/livebench.github.io/main/public/table_2026_06_25.csv'
    );
    if (csvContent) {
      const lines = csvContent.trim().split('\n');
      const header = lines[0].split(',');
      const modelIdx = header.indexOf('model');
      const numericCols = header.filter(c => c !== 'model').map(c => ({
        name: c,
        idx: header.indexOf(c)
      }));
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',');
        const model = cols[modelIdx];
        let sum = 0, count = 0;
        for (const col of numericCols) {
          const val = parseFloat(cols[col.idx]);
          if (!isNaN(val) && val >= 0) {
            sum += val;
            count++;
          }
        }
        if (count > 0) {
          livebenchData.push({ model, score: sum / count });
        }
      }
    }
  }

  console.log(`LMArena: ${lmarenaData.length} modelos, LiveBench: ${livebenchData.length} modelos`);

  const updatedModels = models.map(m => {
    const pattern = m.patron.toLowerCase();
    let aa = null;
    let arena = null;
    let livebench = null;

    const lmarenaModel = lmarenaData.find(r => {
      const n = normalizeName(r.model_name);
      return n.includes(pattern) || pattern.includes(n);
    });
    if (lmarenaModel) {
      arena = lmarenaModel.rating;
    }

    const livebenchModel = livebenchData.find(r => {
      const n = normalizeName(r.model);
      return n.includes(pattern) || pattern.includes(n);
    });
    if (livebenchModel) {
      livebench = Math.round(livebenchModel.score * 10) / 10;
    }

    return {
      patron: m.patron,
      aa,
      arena,
      livebench
    };
  });

  data.actualizado = today;
  data.modelos = updatedModels;

  fs.writeFileSync(benchmarkPath, JSON.stringify(data, null, 2) + '\n');

  const withAA = data.modelos.filter(m => m.aa !== null).length;
  const withArena = data.modelos.filter(m => m.arena !== null).length;
  const withLivebench = data.modelos.filter(m => m.livebench !== null).length;

  console.log(`Resultado: ${data.modelos.length} modelos, ${withAA} con AA, ${withArena} con Arena, ${withLivebench} con LiveBench`);

  const docPath = 'docs/benchmarks-modelos.md';
  const doc = `# Benchmarks de modelos públicos

## Fuentes consultadas

| Fuente | URL | Descripción | Estado |
|--------|-----|-------------|--------|
| **aa** (Artificial Analysis Intelligence Index) | https://artificialanalysis.ai/leaderboards/models | Ranking por inteligencia basado en benchmarks de tareas de razonamiento y programación | **Fallido**: 404 en endpoint API, página con Cloudflare protection |
| **arena** (LMArena) | https://lmarena.ai/leaderboard | Puntaje Elo de texto basado en conversaciones | **Obtenido**: API Hugging Face datasets-server |
| **livebench** (LiveBench) | https://livebench.ai | Promedio global de benchmarks de tareas reales | **Obtenido**: CSV GitHub repo livebench.github.io |

## Fecha de consulta

**${today}**

## Cantidad de modelos

- ${data.modelos.length} modelos procesados
- ${withAA} modelos con datos AA
- ${withArena} modelos con datos LMArena (Elo)
- ${withLivebench} modelos con datos LiveBench (promedio)

## Cómo actualizar el archivo

\`\`\`bash
node server/scripts/actualizar-benchmarks.mjs
\`\`\`

El script:
1. Consulta la API de Hugging Face para LMArena (paginación automática)
2. Descarga el CSV más reciente de LiveBench desde GitHub
3. Normaliza nombres de modelos para emparejar con el patrón
4. Actualiza el archivo \`server/src/data/benchmarks-modelos.json\`

## Comentarios

- LMArena datos son puntajes Elo (mayor = mejor)
- LiveBench es el promedio de todas las categorías numéricas
- Los modelos sin coincidencia quedan con valor \`null\`
`;
  fs.writeFileSync(docPath, doc);
  console.log('Documentación actualizada:', docPath);
}

main().catch(e => { console.error(e); process.exit(1); });