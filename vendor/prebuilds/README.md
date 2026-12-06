# Binarios de better-sqlite3

Estos archivos son binarios oficiales de better-sqlite3 para Node 22 (ABI 127), copiados del release de GitHub para evitar descargarlos durante la instalación.

El instalador apunta `npm_config_better_sqlite3_local_prebuilds` a esta carpeta para que `prebuild-install` encuentre los binarios locales.

Cuando cambie la versión de better-sqlite3 en `package-lock.json`, ejecuta este comando desde la raíz del repositorio.

```sh
node scripts/prebuilds-sqlite.mjs
```

El script descarga los seis binarios del release, verifica su SHA-256, retira los binarios de versiones anteriores y actualiza la tabla.

<!-- prebuilds:inicio -->
<!-- prebuilds:fin -->
