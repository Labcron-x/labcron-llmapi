# Binarios de better-sqlite3

Estos archivos son binarios oficiales de better-sqlite3 para Node 22 (ABI 127), copiados del release de GitHub para evitar descargarlos durante la instalación.

El instalador apunta `npm_config_better_sqlite3_local_prebuilds` a esta carpeta para que `prebuild-install` encuentre los binarios locales.

Cuando cambie la versión de better-sqlite3 en `package-lock.json`, ejecuta este comando desde la raíz del repositorio.

```sh
node scripts/prebuilds-sqlite.mjs
```

El script descarga los seis binarios del release, verifica su SHA-256, retira los binarios de versiones anteriores y actualiza la tabla.

<!-- prebuilds:inicio -->
| Archivo | Tamaño (bytes) | SHA-256 |
| --- | ---: | --- |
| better-sqlite3-v12.10.0-node-v127-win32-x64.tar.gz | 1038445 | 86a12ba6f19ecf1e4db4effaf5918e716d4d4fb60b0316e18d95d569ba62d6bc |
| better-sqlite3-v12.10.0-node-v127-win32-arm64.tar.gz | 906340 | 81ab2327e76e8cc6290a08528d41f19b913d4c5146bfd12c159970fa59559d48 |
| better-sqlite3-v12.10.0-node-v127-darwin-arm64.tar.gz | 975786 | 35533f9ada82cb3f33760c1dc2f128f77c2b34ec2b2ede722824cb64cd50a46a |
| better-sqlite3-v12.10.0-node-v127-darwin-x64.tar.gz | 1020748 | 8d2ef0eb7f880f88882f0a7a7362a15e2d210a077681f0672d0dfc8b919bd91b |
| better-sqlite3-v12.10.0-node-v127-linux-x64.tar.gz | 1088879 | 899dcec7d0e4e2ec35db783a9155b878ae15754512585de7352bbd33cb1d6c48 |
| better-sqlite3-v12.10.0-node-v127-linux-arm64.tar.gz | 1064660 | efb625877ea517be6003c14dbabdb748d0ac172ab50bc4e5af08c2cb272b70c6 |
<!-- prebuilds:fin -->
