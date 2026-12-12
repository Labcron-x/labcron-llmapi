# INV-T157 — Cómo describe Strata su catálogo de modelos (investigación, solo lectura)

**Modo:** lectura
**Agente / modelo:** opencode (o labcron) · por defecto

## Objetivo

Labcron tiene la lista de modelos de Strata escrita fija en `server/src/services/motor-strata.ts`
(`modelosStrata`, `otrosModelos`, `paqueteInfo`, con id, nombre, descripción y por tamaño: `descargaGb`,
`memoriaGb`, `vramIdealGb`). Queremos que Labcron lea ese catálogo desde el Strata instalado, para que un modelo
nuevo aparezca solo al actualizar Strata.

Responde, leyendo SOLO estos archivos (no ejecutes Strata, no descargues nada):
- `C:\Users\Labcron\AppData\Local\Strata\terminal\current\setup.py` (el diccionario `MODELS = {` está cerca de la
  línea 488; busca también funciones que lo lean)
- `C:\Users\Labcron\AppData\Local\Strata\terminal\current\data\*-sources.json`
- `C:\Users\Labcron\AppData\Local\Strata\terminal\current\strata_cli\cli.py` (subcomando `models` y si alguno lista el
  catálogo completo, no solo lo instalado)
- `server/src/services/motor-strata.ts` de este repo (líneas 210-300: cómo está la lista fija hoy)

## Preguntas

1. Estructura de `MODELS`: claves de cada modelo y de cada tamaño/paquete (pega un ejemplo real recortado).
2. ¿Hay un comando de Strata que imprima el catálogo completo en JSON (con `--output json`)? Si no, ¿la forma más
   segura de leerlo es `python -c "import setup; ..."` desde `terminal/current`? ¿`import setup` tiene efectos al
   importarse (descargas, escrituras)?
3. Tabla de correspondencia campo a campo: `MODELS` → `ModeloStrata` / `TamanoOtro` / `paqueteInfo` de Labcron.
   Marca qué campos de Labcron no existen en Strata (p. ej. `vramIdealGb`, la descripción en español).
4. Lista de modelos que hay en `MODELS` hoy frente a los que tiene Labcron: ¿hay alguno que Labcron no muestra?

## Reporte

`docs/agentes/reportes/INV-T157.md` con las 4 respuestas, cortas y con ejemplos reales.
