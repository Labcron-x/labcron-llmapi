# Benchmarks de modelos públicos

## Fuentes consultadas

| Fuente | URL | Descripción | Estado de acceso |
|--------|-----|-------------|------------------|
| **aa** (Artificial Analysis Intelligence Index) | https://artificialanalysis.ai/leaderboards/models | Ranking por inteligencia basado en benchmarks de tareas de razonamiento y programación | **Fallido**: 404 en endpoint API, página con Cloudflare protection |
| **arena** (LMArena) | https://lmarena.ai/leaderboard | Puntaje Elo de texto basado en conversaciones | **Fallido**: Cloudflare protection, sin API pública accesible |
| **livebench** (LiveBench) | https://livebench.ai | Promedio global de benchmarks de tareas reales (codigos, investigación, razonamiento) | **Fallido**: Sitio requiere JavaScript, sin API pública documentada |

## Fecha de consulta

**2026-12-06**

## Cantidad de modelos

- 120 modelos de chat con datos en el catálogo
- 0 modelos con datos recuperados de fuentes públicas

## Modelos sin datos

Todos los modelos del catálogo quedan con valores `null` en todas las fuentes debido a:

1. **Artificial Analysis**: El endpoint `/api/leaderboards` devuelve 404. La página principal está protegida por Cloudflare y requiere JavaScript para renderizar.

2. **LMArena**: El sitio está protegido por Cloudflare (challenge-page) y no expone una API pública accesible con curl simple.

3. **LiveBench**: Es una aplicación SPA que carga datos vía JavaScript. No hay un endpoint JSON público documentado en GitHub.

## Cómo actualizar el archivo

1. Verificar disponibilidad de APIs públicas en cada fuente
2. Ejecutar esta tarea con los nuevos endpoints disponibles
3. Actualizar el campo `actualizado` con la nueva fecha
4. Reemplazar los valores `null` con los datos recuperados

## Comentarios

- Las fuentes están protegidas por medidas anti-bot (Cloudflare, JavaScript-required)
- Se requiere autenticación o scraping avanzado para obtener datos
- Alternativas: APIs de terceros (ej: model-hierarchy de Nan0pk) o scraping con Playwright

## Referencias

- Tarea: `docs/agentes/tareas/T63.md`
- Catálogo de modelos: `server/src/db/migrations/20260101_000000_legacy_baseline.ts`