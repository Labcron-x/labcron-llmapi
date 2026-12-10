# INV-T126 · Qwen4-35B-A3B en llama.cpp

**Labcron todavía no aplica el perfil de Unsloth.** El servicio fija `b13023` y arranca el router con `--models-max 1 --ctx-size <n> --no-webui`, sin opciones por modelo. Agregar los GGUF al catálogo permite ofrecerlos para descarga, pero no demuestra que el binario pueda cargarlos ni que alcance la memoria estimada por Unsloth. La revisión se limitó al worktree, por lo que la compatibilidad de las releases y la sintaxis del preset quedan pendientes de verificación upstream. [motor-local.ts:20](/abs/C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/services/motor-local.ts:20) · [Arranque del router](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/services/motor-local.ts:673) · [T125](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/docs/agentes/tareas/T125.md:15)

## 1. Arquitectura y versión de llama.cpp

El repositorio acredita que Labcron instala `b13023`. No contiene el cargador de modelos de esa versión ni evidencia de que lea el GGUF de Qwen4 y maneje `per_layer_token_embd`. **El soporte de `b13023`, el primer tag compatible y el último tag utilizable quedan sin confirmar.** La tarea T51 describe los builds `b<N>` de entonces como *prereleases*, así que `releases/latest` por sí solo no resuelve cuál es el build publicado más reciente. Para fijar un tag hacen falta dos comprobaciones independientes, que cargue el GGUF real y que pueda dejar el tensor respaldado por el archivo con la configuración de Unsloth. [T51:15](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/docs/agentes/tareas/T51.md:15) · [Tag b13023](https://github.com/ggml-org/llama.cpp/releases/tag/b13023) · [Historial de releases](https://github.com/ggml-org/llama.cpp/releases)

## 2. Opciones de carga y razonamiento

`INV-T126` reproduce este perfil de Unsloth para `UD-Q4_K_XL`:

| Uso | Opciones recogidas en la tarea |
|---|---|
| Carga del engram desde SSD | `--load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU` |
| Muestreo con razonamiento | `--temp 1.0 --top-p 0.95 --top-k 20 --min-p 0.0` |
| Variante sin razonamiento | `--reasoning off --temp 0.7 --top-p 0.8 --presence-penalty 1.5` |

Labcron no envía ninguna de esas opciones al arrancar el router. La evidencia local tampoco confirma cuáles acepta `b13023`, si `-ot` y `--override-tensor` son equivalentes en ese tag, ni si `--lazy-mode` funciona con el backend instalado. La comprobación para el tag candidato debe cubrir tanto `llama-server --help` como una carga real. Que el parser acepte un argumento no demuestra que el tensor se cargue de la forma prevista. [INV-T126:3](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/docs/agentes/tareas/INV-T126.md:3) · [Argumentos de b13023 para contrastar](https://github.com/ggml-org/llama.cpp/blob/b13023/common/arg.cpp) · [Guía de Unsloth citada en la tarea](https://unsloth.ai/docs/models/qwen4)

## 3. Presets por modelo en modo router

La integración candidata es un INI administrado por Labcron, pasado al proceso padre con `--models-preset <ruta>`, con una sección por ID. Este es el **formato candidato**, pendiente de validar con el parser del tag elegido:

```ini
[unsloth/Qwen4-35B-A3B-GGUF:UD-Q4_K_XL]
load-mode = mmap
lazy-mode = on
override-tensor = per_layer_token_embd=CPU
temp = 1.0
top-p = 0.95
top-k = 20
min-p = 0.0
```

Hay que verificar si la sección se aplica al ID descubierto en `LLAMA_CACHE` o requiere declarar `hf-repo`, y si esa declaración hace aparecer modelos aún sin descargar. La prueba del proceso hijo debe demostrar que recibe las opciones del engram, que aplica el muestreo del preset cuando la petición omite esos campos y que respeta los valores enviados explícitamente. La variante sin razonamiento se prueba sobre el mismo ID, para evitar duplicar entradas del inventario. [Inventario de Labcron](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/services/motor-local.ts:842) · [Documentación del router de b13023 para contrastar](https://github.com/ggml-org/llama.cpp/blob/b13023/tools/server/README.md)

## 4. Actualización del motor y riesgo para lo instalado

- **Assets.** Cambiar `VERSION` actualiza las URLs del tag y el prefijo `llama-<tag>-bin-`. Hay que cotejar los nombres publicados para Windows x64 CPU, Vulkan y CUDA 12.4/13.5, Windows ARM64 CPU, macOS ARM64 Metal y x64 CPU, y Linux x64 CPU/Vulkan y ARM64 CPU. En Windows CUDA se verifica también `cudart-llama-bin-<sufijo>` y que sus DLL puedan copiarse junto a `llama-server.exe`. Los digests se leen de la API de GitHub y se verifican antes de extraer, por lo que no hay hashes fijos que sustituir en el código. T51 dejó constancia de que en su consulta a `b13023` solo vio los archivos de código fuente y que verificó los binarios con metadatos simulados. [Matriz de assets](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/services/motor-local.ts:33) · [Nombres](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/services/motor-local.ts:173) · [Verificación](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/services/motor-local.ts:315) · [Reporte T51](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/docs/agentes/reportes/T51.md:59)
- **Caché e IDs.** Los binarios viven en `<versión>-<backend>` y `LLAMA_CACHE` apunta a `modelos/` o a la carpeta configurada. Conservar esa ruta debería evitar redescargas si el nuevo binario mantiene el formato de caché. Apagado, Labcron reconstruye `org/repo:CUANT` desde los snapshots y comprueba los shards. Encendido, toma los IDs de llama.cpp. Si el nuevo router cambia esos IDs o su capitalización, la sincronización puede retirar registros previos y sus referencias en perfiles y fallbacks aunque los GGUF sigan en disco. La actualización actual también elimina el binario anterior antes de comprobar que el nuevo reinicia bien. Conviene conservar el anterior hasta verificar `/health` y la compatibilidad del inventario, antes de sincronizar cambios con el router de Labcron. [Caché](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/services/motor-local.ts:210) · [Inventario apagado y encendido](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/services/motor-local.ts:842) · [Sincronización de IDs](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/services/motor-local.ts:628) · [Reemplazo del binario](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/services/motor-local.ts:373)

## 5. Propuesta mínima y cálculo de memoria

1. **Catálogo.** Añadir un campo opcional `perfilLlamaCpp` a las cuatro cuantizaciones de Qwen4 y resolverlo en el servidor a un perfil fijo con las opciones del engram y de muestreo. Conservar `tamanoMb` para la descarga y `ramMinMb` para la memoria del perfil. Documentar el contexto de referencia de la medición. El catálogo anuncia hasta 1 M de tokens y Labcron arranca con 8192 por defecto, de modo que el dato de memoria debe vincularse al contexto efectivo. [Cuantizaciones de T125](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/docs/agentes/tareas/T125.md:22) · [Contexto de Labcron](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/services/motor-local.ts:200)
2. **Arranque.** Reutilizar el lector del catálogo en `encender()` y generar un solo INI fuera de la caché antes de `spawn`, con los IDs canónicos y el contexto global configurado. Condicionar el perfil a la versión **instalada** y validada. Con una versión anterior, la tarjeta debe indicar que hace falta actualizar antes de aplicar la estimación de memoria del perfil SSD. [Lectura del catálogo](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/services/motor-local.ts:1102) · [Versión instalada](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/services/motor-local.ts:192)
3. **«Cabe / Justo».** Usar los `ramMinMb` de T125 como cifras iniciales condicionadas al perfil: `25600`, `21504`, `17408` y `12288` MiB para Q4 XL, IQ4 XS, Q3 XL e IQ2 XXS. Medir el pico con los pesos residentes, las páginas activas del engram, la caché KV al contexto elegido, los buffers y el proyector si se usa visión. Mantener los umbrales actuales de hasta el 80 % del presupuesto para «Cabe» y hasta el 100 % para «Justo». En memoria unificada se evalúa un solo presupuesto. Con GPU discreta, conviene comprobar también que la parte de CPU y la de GPU caben en sus presupuestos respectivos, porque sumarlos puede ocultar que uno se agota. El espacio en SSD sigue siendo una comprobación aparte. Con la heurística actual, por ejemplo, 32 GiB en Apple Silicon dan 24 GiB utilizables y marcarían «No cabe» para Q4 XL con un mínimo de 25 GiB. [Estimaciones de T125](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/docs/agentes/tareas/T125.md:22) · [Cálculo actual](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/services/motor-local.ts:1085)
4. **Pruebas.** Ampliar las pruebas de argumentos de arranque, assets y SHA-256, inventario apagado y límites de encaje. La prueba del catálogo hoy exige `ceil(tamanoMb × 1,2) + 1024` para todos los modelos y un máximo de 16 entradas. T125 requiere ajustar esas dos expectativas. Con el binario real, probar un GGUF existente y Q4 XL en la misma caché, comprobar IDs con el motor apagado y encendido, revisar los logs del proceso hijo, completar una petición y medir memoria al contexto efectivo. Verificar también el progreso SSE, que ya tiene tratamiento específico para `b13023`. [Pruebas del motor](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/__tests__/routes/local.test.ts:220) · [Pruebas de caché](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/__tests__/services/motor-local-cache.test.ts:22) · [Pruebas del catálogo](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/__tests__/data/modelos-locales.test.ts:45) · [SSE](C:/Users/Equipo/wt-labcron-llmapi-INV-T126/server/src/services/motor-local.ts:999)

## Verificación y dudas

**Archivos tocados:** ninguno. Las lecturas y búsquedas locales con PowerShell y Node terminaron con código `0`. La revisión fue estática, sin Git, pruebas, compilación ni ejecución de llama.cpp. La decisión pendiente para implementar es fijar un tag con binarios y digests para las plataformas ofrecidas, y demostrar con ese mismo tag que el router aplica el preset al ID existente y carga el engram con el consumo esperado.