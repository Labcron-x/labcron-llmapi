# REA en Labcron LLM

[REA](https://github.com/morluto/rea) (*Reverse Engineer Anything*) es una CLI y servidor MCP de ingeniería
inversa: analiza binarios, aplicaciones y comportamiento en ejecución. En Labcron LLM se ofrece como módulo
opcional y sus herramientas aparecen con el prefijo `rea__` en el servidor MCP cuando el ajuste
`enable_rea_mcp` está encendido.

- **Autor:** morluto
- **Licencia:** MIT (ver `vendor/rea/LICENSE`)
- **Origen de la copia:** `github.com/morluto/rea`, fijada en `vendor/rea.upstream.json` (repositorio, commit,
  fecha, ref, versión y método de copia)

La copia vive en `vendor/rea/` y **no es un workspace de npm**: tiene su propio `package-lock.json` y `.npmrc`
(`engine-strict=true`), y se compila aparte. No edites archivos dentro de `vendor/rea/`; para traer cambios usa
la actualización de abajo.

## Requisito de Node

La versión de Node que requiere la copia de REA figura en `node.required` al ejecutar la comprobación de abajo.
Si Node no cumple el requisito, el script se detiene con código `2` y explica qué versión instalar.

## Compilar

```bash
npm run rea:build
```

En Windows, si faltan el módulo nativo x64 o su manifiesto, el script los restaura desde el paquete npm oficial
`rea-agents` de la misma versión que la etiqueta de la copia. Valida el manifiesto y comprueba el SHA-256 del
módulo antes de copiar los dos archivos. Si falla la restauración, termina con código `3` e indica cómo actualizar
la copia con `npm run rea:update`.

La compilación hace `npm ci` dentro de `vendor/rea` y luego `npm run build:cached` (compila `dist/` y el artefacto
de skills que usa `vendor/rea/scripts/rea.mjs`). Para ver el estado sin compilar:

```bash
node scripts/rea-build.mjs --check
```

Imprime un JSON con `vendored`, `built`, `node: { current, required, ok }` y `native`. En Windows, `native` indica
si están los dos archivos del módulo nativo. En otros sistemas vale `null`.

## Actualizar

```bash
npm run rea:update
```

Clona con `--depth 1` la etiqueta estable más reciente de `morluto/rea` según SemVer (`rea-agents-<x.y.z>`),
reemplaza `vendor/rea/` con un `git archive` del commit y registra la etiqueta en `vendor/rea.upstream.json`.
Puedes seleccionar otra ref con `node scripts/rea-update.mjs <ref>`. Una rama como `main` puede incluir cambios
en el código nativo aunque conserve el número de versión del paquete. Para compilar esa copia en Windows,
primero genera el módulo nativo del mismo commit en Linux con MinGW.

## Plazo del análisis

El análisis de aplicaciones JavaScript en el servidor tiene un plazo de 15 minutos. Para configurarlo, usa
`LABCRON_REA_ANALYZE_TIMEOUT_MS` con un entero en milisegundos entre `1` y `2147483647`. Un valor vacío o
fuera de ese intervalo conserva el plazo predeterminado.

## Qué no incluye

La copia no trae los submódulos opcionales de `third_party/` (binwalk, ghidra-nativeaot, jadx-headless-mcp,
unblob, wakaru), que tampoco forman parte del paquete npm `rea-agents`. Algunas integraciones externas (Ghidra,
IDA, Hopper) requieren que instales esas herramientas por tu cuenta.

## Dónde no está

REA no se incluye en la imagen Docker (el módulo informa "no disponible" allí) ni en la app de escritorio. Solo
existe cuando compilas la copia de `vendor/rea` en un checkout local.
