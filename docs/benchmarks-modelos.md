# Benchmarks de modelos públicos

Fuente de datos para el perfil Default ordenado por capacidad (T64). Guarda, por cada modelo de las
fuentes públicas, su nombre normalizado (`patron`) y sus valores. `aa` queda **null** siempre
(Artificial Analysis bloquea el acceso: 404 en `/api/leaderboards` y protección Cloudflare en la página).

## Cómo actualizar

    node server/scripts/actualizar-benchmarks.mjs

El script:
1. Baja LMArena de la API de Hugging Face (dataset `lmarena-ai/leaderboard-dataset`, config
   `text_style_control`, split `latest`, paginado por 100; solo `category = overall`, rating máximo si hay varias filas).
2. Baja el CSV más reciente de LiveBench (`table_YYYY_MM_DD.csv` del repo
   `LiveBench/livebench.github.io`); `livebench` = promedio de sus columnas numéricas.
3. Normaliza cada nombre con `normalizar()`, fusiona por el nombre y reescribe
   `server/src/data/benchmarks-modelos.json` (orden: `patron` más largo primero; en empate usa el rating más alto).

Node 20+ (fetch nativo), sin dependencias, timeout 30 s por petición.

## Reglas de `normalizar()`

- Minúsculas.
- Quita todo hasta la última `/` (prefijos `openai/`, `meta-llama/`, `accounts/fireworks/models/`, `@cf/meta/`).
- Quita `':free'` y `':<tamaño>'` (p. ej. `':480b'`).
- `_` y espacios → `-`.
- `v3p3` → `3.3` (y `llama-v3p3` → `llama-3.3`).
- Al final, repetidamente: `-instruct`, `-it`, `-chat`, `-versatile`, `-latest`, `-preview`, `-exp`,
  `-thinking`, `-reasoning`, fechas `-AAAAMMDD` / `-AAAA-MM-DD` / `-MMDD` y `-v1`.

Ejemplos: `llama-3.3-70b-versatile`, `meta-llama/llama-3.3-70b-instruct:free` y
`accounts/fireworks/models/llama-v3p3-70b-instruct` → todos `llama-3.3-70b`.

## Estado de esta actualización (2026-12-06)

- Modelos guardados: **441**
- Con dato LMArena (arena): **421**
- Con dato LiveBench (livebench): **28**
- Con dato Artificial Analysis (aa): **0** (fuente bloqueada)

## Cobertura del catálogo

De **130** `model_id` del catálogo (migraciones `INSERT INTO models` + catálogos de
proveedores en `server/src`), quedan cubiertos **76** (un `model_id` está cubierto si algún
`patron` está contenido en `normalizar(model_id)`; gana el más largo).

Familias más usadas:

| familia | model_id en catálogo | cubiertos | sin datos |
|---------|------:|------:|------:|
| llama | 17 | 15 | 2 |
| qwen | 11 | 5 | 6 |
| deepseek | 10 | 10 | 0 |
| gemini | 7 | 6 | 1 |
| gpt | 12 | 8 | 4 |
| mistral | 6 | 3 | 3 |
| gemma | 8 | 7 | 1 |
| kimi | 8 | 4 | 4 |
| glm | 8 | 8 | 0 |

### Modelos del catálogo SIN dato en ninguna fuente

`@cf/ibm-granite/granite-4.0-h-micro`
`@cf/moonshotai/kimi-k2.5`
`@cf/nvidia/nemotron-3-120b-a12b`
`Qwen/Qwen3-Coder-Next`
`baidu/cobuddy:free`
`big-pickle`
`codestral-latest`
`cogito-2.1:671b`
`cognitivecomputations/dolphin-mistral-24b-venice-edition:free`
`command-a-03-2025`
`command-a-reasoning-08-2025`
`devstral-2:123b`
`devstral-latest`
`gemini-3.5-flash`
`gemma4:31b`
`gpt-oss:120b`
`gpt-oss:20b`
`groq/compound`
`groq/compound-mini`
`inclusionai/ling-2.6-1t:free`
`inclusionai/ling-2.6-flash:free`
`kimi-k2-thinking`
`kimi-latest`
`liquid/lfm-2.5-1.2b-instruct:free`
`liquid/lfm-2.5-1.2b-thinking:free`
`llama3.1-8b`
`magistral-medium-latest`
`ministral-8b-2512`
`ministral-8b-latest`
`mistral-large-latest`
`mistral-small-latest`
`moonshotai/kimi-k2:free`
`nemotron-3-super-free`
`nemotron-3-ultra-free`
`nousresearch/hermes-3-llama-3.1-405b:free`
`nvidia/nemotron-3-nano-30b-a3b`
`nvidia/nemotron-3-nano-30b-a3b:free`
`nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`
`nvidia/nemotron-3-super-120b-a12b`
`nvidia/nemotron-3-super-120b-a12b:free`
… y otros 14 más.

## Cómo leer el JSON

```json
{
  "actualizado": "YYYY-MM-DD",
  "fuentes": { "aa": "<url>", "arena": "<url>", "livebench": "<url>" },
  "modelos": [ { "patron": "llama-3.3-70b", "aa": null, "arena": 1450.5, "livebench": 74.2 } ]
}
```

`arena` es el puntaje Elo (mayor = mejor). `livebench` es el promedio de sus sub-benchmarks (0-100).
