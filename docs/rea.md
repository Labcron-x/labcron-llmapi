# REA en Labcron LLM

[REA](https://github.com/morluto/rea) (*Reverse Engineer Anything*) es una CLI y servidor MCP de ingeniería
inversa: analiza binarios, aplicaciones y comportamiento en ejecución. En Labcron LLM se ofrece como módulo
opcional y sus herramientas aparecen con el prefijo `rea__` en el servidor MCP cuando el ajuste
`enable_rea_mcp` está encendido.

- **Autor:** morluto
- **Licencia:** MIT (ver `vendor/rea/LICENSE`)
- **Origen de la copia:** `github.com/morluto/rea`, fijada en `vendor/rea.upstream.json` (repositorio, commit,
  fecha, versión y método de copia)

La copia vive en `vendor/rea/` y **no es un workspace de npm**: tiene su propio `package-lock.json` y `.npmrc`
(`engine-strict=true`), y se compila aparte. No edites archivos dentro de `vendor/rea/`; para traer cambios usa
la actualización de abajo.

## Requisito de Node

REA pide `^22.23.4 || ^24.22.1 || >=26.12.1`. Con otra versión, el script de compilación se detiene y explica
cuál instalar; el router sigue funcionando, solo el módulo REA queda no disponible.

## Compilar

```bash
npm run rea:build
```

Hace `npm ci` dentro de `vendor/rea` y luego `npm run build:cached` (compila `dist/` y el artefacto de skills
que usa `vendor/rea/scripts/rea.mjs`). Para ver el estado sin compilar:

```bash
node scripts/rea-build.mjs --check
```

Imprime un JSON con `vendored`, `built` y `node: { current, required, ok }`.

## Actualizar

```bash
npm run rea:update
```

Clona `morluto/rea` (`--depth 1`, rama `main` por defecto), reemplaza `vendor/rea/` con un `git archive` del
commit, reescribe `vendor/rea.upstream.json` y muestra los pasos siguientes (incluido `npm run rea:build`). No
hace `git add` ni commit. Puedes pasar otra ref: `node scripts/rea-update.mjs <ref>`.

## Qué no incluye

La copia no trae los submódulos opcionales de `third_party/` (binwalk, ghidra-nativeaot, jadx-headless-mcp,
unblob, wakaru), que tampoco forman parte del paquete npm `rea-agents`. Algunas integraciones externas (Ghidra,
IDA, Hopper) requieren que instales esas herramientas por tu cuenta.

## Dónde no está

REA no se incluye en la imagen Docker (el módulo informa "no disponible" allí) ni en la app de escritorio. Solo
existe cuando compilas la copia de `vendor/rea` en un checkout local.
