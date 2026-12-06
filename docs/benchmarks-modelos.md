# Benchmarks de modelos públicos

## Fuentes consultadas

| Fuente | URL | Descripción | Estado |
|--------|-----|-------------|--------|
| **aa** (Artificial Analysis Intelligence Index) | https://artificialanalysis.ai/leaderboards/models | Ranking por inteligencia basado en benchmarks de tareas de razonamiento y programación | **Fallido**: 404 en endpoint API, página con Cloudflare protection |
| **arena** (LMArena) | https://lmarena.ai/leaderboard | Puntaje Elo de texto basado en conversaciones | **Obtenido**: API Hugging Face datasets-server |
| **livebench** (LiveBench) | https://livebench.ai | Promedio global de benchmarks de tareas reales | **Obtenido**: CSV GitHub repo livebench.github.io |

## Fecha de consulta

**2026-12-06**

## Cantidad de modelos

- 128 modelos procesados
- 0 modelos con datos AA
- 10 modelos con datos LMArena (Elo)
- 7 modelos con datos LiveBench (promedio)

## Cómo actualizar el archivo

```bash
node server/scripts/actualizar-benchmarks.mjs
```

El script:
1. Consulta la API de Hugging Face para LMArena (paginación automática)
2. Descarga el CSV más reciente de LiveBench desde GitHub
3. Normaliza nombres de modelos para emparejar con el patrón
4. Actualiza el archivo `server/src/data/benchmarks-modelos.json`

## Comentarios

- LMArena datos son puntajes Elo (mayor = mejor)
- LiveBench es el promedio de todas las categorías numéricas
- Los modelos sin coincidencia quedan con valor `null`
