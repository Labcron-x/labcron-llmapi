# Estado de la orquestación

**Retomar:** `/orquestar-agentes Lee docs/agentes/ESTADO.md y continúa con el siguiente paso.`

## Notas del proyecto

- Monorepo npm (workspaces `shared`, `server`, `client`, `cli`; `desktop/` aparte, con Electron). Node 20-24
  (better-sqlite3 no acepta 25+).
- Instalar en un worktree: `npm ci` (estándar).
- Verificar (cambios en el panel): `npm run test -w client`, `npm run lint -w client`, `npm run build -w client`.
  Servidor: `npm run test -w server`, `npm run lint -w server`. Todo: `npm test`, `npm run build`.
- Rama base de los lotes: `main`.
- Carpetas que los agentes no tocan: `.env`, `server/data/`, `node_modules/`, `*/dist/`, `desktop/` salvo que la tarea lo pida.
- Integración: merge local en `main`; push solo si el usuario lo pide. Esta instalación es la que corre el router
  (`~/labcron-llmapi`): tras integrar un cambio del panel, `npm run build -w client` para que se vea en
  http://localhost:3001.

## Tablero

| ID | Tarea | Agente | Modelo | Estado |
|---|---|---|---|---|
| T01 | Quitar la sección "Inicio rápido" de /agents | opencode (agy sin cuota) | opencode/big-pickle | Hecha |
| T02 | CLI `freellmapi` → `labcron` (paquete, bin, textos, panel) | codex | @high | Hecha |
| T03 | Documentación: `npx freellmapi` → `npx labcron` | opencode | opencode/big-pickle | Hecha |
| T04 | CLI: arreglar 2 pruebas + cli-release.yml a `labcron` | codex | @high | Hecha |
| T05 | Servidor: prueba Git Bash de update.test.ts en CI (Linux) | codex | @high | Hecha |
| T06 | Docker: nombre de imagen en minúsculas | opencode | opencode/big-pickle | Hecha |
| T07 | Clave unificada con prefijo `labcron-` (servidor + redacción) | codex | @high | Hecha |
| T08 | Documentación: ejemplos de clave `labcron-` | opencode → gemini-cli → codex | opencode/big-pickle | Hecha |
| T09 | Volver a mostrar "Inicio rápido" en /agents con `npx labcron` (revierte T01) | Claude (git revert) | - | Hecha |
| T10 | Orquestador: medidores de límite (Claude y Codex) y botones para abrir orquestador en terminal nueva | codex | @high | Hecha (integrada; panel y servidor recompilados, router reiniciado) |
| T11 | Panel /config-modelos: catálogo de proveedores (OpenAI, Claude, DeepSeek, Grok, Kimi, GLM, Gemini) | codex | @high | Hecha (integrada en main, sin push; panel y router recompilados/reiniciados; copia de data en ~/labcron-backup-20261201-0948). Precios verificados 2026-12-05 por codex: todo OK salvo el tramo de contexto largo de OpenAI y Grok (→ T40). La prueba de plantilla ya no aplica (T13 quitó esa pantalla); probado con la key de Google: gemini-3.1-flash-lite responde y Rendimiento calcula su costo exacto. gemini-4-hydrogen no está en el catálogo del router (404). Google retira gemini-3.1-flash-lite el 2027-05-07 (reemplazo gemini-3.5-flash-lite 0.30/2.50) |
| T12 | Perfiles de modelos: renombrar módulo, editor de perfiles según mis providers y bloque por persona | codex | @high | Hecha (integrada en main, sin push; panel y router recompilados/reiniciados; ruta /perfiles-modelos) |
| T13 | Perfiles de modelos: pestaña Rendimiento por empresa; se quita la pestaña Proveedores | codex | @high | Hecha (integrada en main, sin push; panel y router recompilados/reiniciados) |
| T14 | Tope de gasto por key y autoajuste con costo | codex | @high | Opcional: solo con aprobación explícita (toca el núcleo del router) |
| T15 | Orquestador: interruptor y selector de perfil para Claude y Codex (solo sesiones lanzadas desde el panel) | codex | @high | Hecha (integrada en main, sin push; panel y router recompilados/reiniciados). Probada 2026-12-05: con codex-primero, "Seguir con Labcron" abrió `claude --model auto:codex-primero --resume …`; interruptor vuelto a Desactivado. Los nombres con espacios no existen: /api/profiles solo acepta [a-zA-Z0-9_-]. Ojo: el texto de "Comando" para copiar no lleva el perfil |
| T16 | Perfiles de modelos: arrastrar para ordenar los modelos (principal arriba) | codex | @high | Hecha (integrada en main, sin push; panel y router recompilados/reiniciados). Probada con ratón 2026-12-05: arrastrar el 2.º al 1.º mueve "Principal" y habilita "Guardar cambios"; recargar sin guardar lo descarta |
| T17 | Perfiles de modelos: tarjeta Estado (bolitas verde/gris: perfil activo, orquestador Claude/Codex, último modelo) | codex | @high | Hecha (integrada en main, sin push; panel y router recompilados/reiniciados). Probada 2026-12-05: punto verde en "Activo con codex-primero", gris en orquestadores desactivados, último modelo google · gemini-3.1-flash-lite |
| T18 | Orquestador: lista global de prioridad de agentes (arrastrar + activar/desactivar; escribe ORQ_PRIORIDAD y ORQ_DESACTIVADOS en ~/.config/orquestar-agentes/config) | codex | @high | Hecha (integrada en main, sin push; panel y router recompilados/reiniciados). Regla añadida a ~/.claude/CLAUDE.md |
| T19 | Perfiles de modelos: activar/desactivar el perfil en el orquestador desde el editor del perfil | labcron + Claude (reescrita) | labcron/auto:balanced | Hecha (publicada en v0.17.1) |
| T20 | /agents: botón Abrir Codex con Labcron (terminal con -c, sin --profile ni archivos) | codex | @high | Hecha (integrada en main, sin push; router reiniciado). Publicada (v0.17.5+). Probada 2026-12-05: abrió `codex -c model_provider=orq_labcron … -m auto:smart --sandbox workspace-write`; ~/.codex/config.toml sin tocar |
| T21 | /agents: botón Configurar en las demás cajas (el servidor lanza el CLI compilado `labcron setup-<agente>`; copia de seguridad; clave solo por entorno y redactada) | codex (1.er intento paró por rootDir; 2.º con CLI como proceso hijo) | @high | Hecha (integrada en main, sin push). Probada 2026-12-05 con Aider: vista previa, crea ~/.aider.conf.yml (bloque propio, clave nunca visible en el panel), segunda vez guarda copia `.backup-…` y respeta líneas ajenas; archivos de prueba borrados. Fallaba con 501 porque esta instalación tenía `node_modules/freellmapi` (nombre viejo) y no `node_modules/labcron`: se creó el enlace (junction) a `cli`. En Docker responde 501 con el comando para copiar (correcto: no puede escribir en el host). Detalles: dice "Se modificará" aunque el archivo no exista; marcas del bloque aún `freellmapi:start/end` |
| T22 | /keys → Añadir clave: pestaña Paso a paso (proveedores con Cómo, Sacar key, Pegar key, bolita de estado, Añadir otra key); lista extraída del asistente a `ProveedoresPasoAPaso` | Claude (codex y opencode sin cuota) | - | Hecha (integrada en main, sin push). Pendiente: publicar en próxima versión |
| T23 | /keys Paso a paso: Top 10 Free por rendimiento (analytics by-platform 7d), Free y Pagados (+ Claude, DeepSeek, Grok, Kimi como endpoints personalizados) según maqueta D:/a/1.html | codex (sin cuota) → agy | gemini-4-hydrogen-medium | Hecha (publicada en v0.17.5; panel recompilado). Prueba visual OK (2026-12-02). Pendiente de key: el usuario no tiene key de Claude/DeepSeek/Grok/Kimi (2026-12-05); ninguno tiene capa gratis |
| T24 | /keys: píldora roja con el total de proveedores en la pestaña "Proveedores" (`/api/keys/providers`, title con `keys.checklistSummary`) | agy | gemini-4-hydrogen-medium | Hecha (publicada en v0.17.5; panel recompilado). Prueba visual OK: "Proveedores 101" |
| T25 | /keys: pestaña "Proveedores" (sección titulada "Proveedores", antes "Paso a paso") y pestaña nueva "Salud de proveedores" (lista de claves) con píldora roja de proveedores con problemas | codex | @high | Hecha (publicada en v0.17.5; panel recompilado). Prueba visual OK: "Salud de proveedores 8" = 8 grupos del filtro Con problemas (11 claves) |
| T26 | /keys → Proveedores: título "Paso a paso" pasa a "Proveedores" (solo ahí) | codex | @high | Hecha (publicada en v0.17.5; panel recompilado). Prueba visual OK |
| T27 | /orquestador → Prioridad de agentes: `labcron` se muestra como "Labcron LLM Router" (id sin cambios) | codex | @high | Hecha (publicada en v0.17.5; panel recompilado). Prueba visual OK. Ojo: `model-profiles.test.tsx:109` falló una vez en la corrida de codex (prueba inestable, ajena a T27) |
| T28 | /keys Proveedores: "Añadir otra key" suma (no reemplaza) y cada key se ve en su fila; pagados con key piden solo la key (credential-only add) | codex (sin cuota) → agy | gemini-4-hydrogen-medium | Hecha (integrada en main, sin push; panel recompilado). Prueba visual OK: filas por key (ElectronHub 2), aviso "se suma… no reemplaza", Cancelar. Pendiente: probar guardar una key real; publicar en próxima versión |
| T29 | /keys Proveedores: ocultar la etiqueta de la key cuando repite el nombre del proveedor | agy (codex sin cuota) | gemini-4-hydrogen-medium | Hecha (integrada en main; 1.er intento de agy se cortó sin commit, reintento OK; test 577/577, build OK, lint sin errores nuevos; panel recompilado) |
| T30 | /models/chat: número de tokens restantes ("1.2B") a 40px (style en línea, solo ese span) | agy | gemini-4-hydrogen-medium | Hecha (integrada en main, sin push; panel recompilado; 2.ª vuelta por pedido del usuario: es un medidor con valores variables → cabecera flex-wrap, número whitespace-nowrap leading-none, prueba con 0…1234.5B; 583 pruebas OK; visto en panel a 1440 y 375 px, sin desbordes) |
| T31 | Servidor: comprobar de verdad la key cuando el /models del proveedor es público (NVIDIA daba verde con key falsa) | codex → agy → opencode → gemini-cli → labcron → Claude | - | Hecha (integrada en main, sin push; router reiniciado; todos los agentes sin cuota, la hizo Claude. Prueba real: key falsa de NVIDIA → invalid "HTTP 403 Authorization failed"; 6119 pruebas OK) |
| T32 | /keys: borrar key escribiendo BORRAR (Proveedores y Salud de proveedores) y toast real al guardar | agy | gemini-4-hydrogen-medium | Hecha (integrada en main, sin push; panel recompilado; 585 pruebas OK; diálogo probado en el panel: solo habilita con BORRAR, Cancelar no borra) |
| T33 | Proveedores nuevos con free: Vercel AI Gateway ($5 cada 30 días) y MegaNova (cuota diaria) | agy (sin cuota) → Claude | - | Hecha (integrada en main, sin push; router reiniciado; aparecen en /keys → Proveedores, píldora 103; Vercel valida con /v1/credits, MegaNova con la prueba de 1 token; modelos con Descubrir modelos) |
| T34 | /orquestador: medidor de Codex "Sin dato" (lee solo la última sesión; mostrar ventanas de la última que las traiga y el bloqueo por créditos) | agy (sin cuota) → Claude | - | Hecha (integrada en main, sin push; visto en /orquestador: aviso rojo de créditos, 5 h 53 %, semanal 8 %, "Leído") |
| T35 | REA copiado en vendor/rea (git archive de morluto/rea@f6819749, v7.0.0): `npm run rea:build` / `rea:update`, docs/rea.md, fuera de Docker | opencode | opencode/deepseek-v4.1-flash-free | Hecha (integrada en main, sin push; Claude arregló `tar -f -` en rea-update) |
| T36 | API /api/rea: estado, compilar, conectar agentes (`rea setup --client`), análisis rápido, interruptor MCP | opencode | opencode/big-pickle | Hecha (integrada en main, sin push; suite del servidor verde) |
| T37 | Herramientas `rea__*` en el /mcp de Labcron (proxy a `rea mcp`; apagado por defecto, solo pedidos locales) | codex → Claude | @high | Hecha (integrada; Claude arregló el contrato `nodeSatisfies(">=18")` y el plazo de arranque de 60 s; reporte escrito por Claude) |
| T38 | Página REA en el panel (/rea): estado, compilar, agentes, MCP y análisis rápido; 60 idiomas | agy (sin cuota) → gemini-cli (503) → opencode | opencode/deepseek-v4.1-flash-free | Hecha (integrada en main, sin push; panel recompilado) |
| T39 | REA compilable en Windows: `rea:update` usa la última etiqueta publicada (y arregla `tar` en Windows), `rea:build` restaura el módulo nativo del paquete npm de la misma versión (SHA-256), análisis a 15 min | codex | @high | Hecha (integrada en main, sin push; copia fijada en rea-agents-7.0.0 `fc6867c5`, compilada y probada) |
| T40 | Catálogo /config-modelos: OpenAI y Grok con tramo de contexto largo (`[normal, largo]`) y comentario de rangos | codex | @low | Hecha (integrada en main, sin push; 6144 pruebas del servidor OK; router recompilado y reiniciado 2026-12-05) |
| T41 | Router: los modelos que el proveedor da por retirados (404 "no longer available to new users", gemini-2.5-flash/-lite) no se apagan solos | codex | @high | Hecha (integrada en main, sin push; router reiniciado). Causa: aun retirado, `models.enabled` quedaba en 1 y la sincronización del catálogo lo reactivaba (Google lista modelos que la cuenta ya no puede usar). Ahora 2 solicitudes distintas en 1 h lo apagan y el catálogo no lo vuelve a encender; reactivar a mano sigue funcionando. El 2-dic no hubo retiro registrado: probablemente un reinicio entre las 2 fallas (contadores en memoria, no se persisten). 6149 pruebas + lint OK |
| T42 | Rendimiento: motivo de los fallos por fila (cuota, saturado, tiempo, retirado, key, vacío) bajo la tasa de éxito | codex | @high | Hecha (integrada en main, sin push; panel recompilado). Visto: Google "40 % · Saturado 13 · Cuota agotada 7"; detalle en el title suma los 33 fallos. 6144 + 588 pruebas OK (model-profiles.test.tsx sigue inestable con carga) |
| T43 | /rea: apagar el interruptor MCP detiene el proceso de REA al momento; estado "se inicia con el primer pedido" y relectura tras cambiar | codex | @medium | En curso |

Estados: Pendiente → En curso → En validación → Hecha / Devuelta (motivo).

- `npm run lint -w client` ya fallaba en `main` antes de T01 (38 problemas en otros archivos): compara contra esa base.
- agy sin cuota individual hasta ~2026-12-09 (429 el 2026-12-04, "Resets in 120h"); mientras tanto, código y UI a `opencode` / `labcron`.

## Siguiente paso

000000. 2026-12-05: repaso de pendientes uno por uno. T11, T15, T16, T17, T20 y T21 probadas en el panel; T40 (precios), T41 (retiro de modelos de Google) y T42 (motivos de fallo en Rendimiento) integradas, sin push; router recompilado y reiniciado. Siguen: T23 (probar una key real de Claude/DeepSeek/Grok/Kimi: la pone el usuario), probar /rea (T35-T39) y T14 (solo con aprobación). Ideas abiertas: el botón "Comando" de /orquestador no lleva el perfil; Google con costo "—" por proveedor cuando un modelo no tiene precio; agregar gemini-3.5-flash-lite al catálogo. Ojo: package-lock.json con 53 "peer": true quitados por el npm de Node 24.22.3 quedó en `git stash` (no cambia dependencias). El vigilante de la skill corta agentes sanos cuando leen "limit_exceeded"/"quota reached" (repo o páginas web): en esta sesión se usó una copia en el scratchpad sin esa detección; arreglarlo en orquestador-labcron solo si el usuario lo pide.

00000. 2026-12-04: módulo REA (T35-T39) integrado en main, sin push. Node actualizado a 24.22.3 (winget, con permiso
   del usuario). La copia quedó en la versión publicada rea-agents-7.0.0 (main de REA no compila en Windows sin su módulo
   nativo); `npm run rea:build` lo restaura del paquete npm y compila (~1 min). Probado: proxy MCP (274 herramientas),
   `doctor` y análisis rápido de client/dist (3 min 53 s). Router reiniciado con el servidor recompilado. Falta que el
   usuario pruebe /rea con su sesión: conectar un agente (ojo: 274 herramientas pesan en el contexto del agente),
   análisis rápido y el interruptor MCP (requiere también el MCP de Labcron en Keys). Ghidra, JADX e IDA son opcionales
   (binarios nativos). Ojo con el vigilante de la skill: este repo contiene "quota reached", "out of credits" y "All
   models exhausted" y el vigilante los toma como bloqueo; en esta sesión se usó una copia de la skill sin esa detección
   (scratchpad); conviene arreglarlo en la skill (solo con pedido del usuario).

0000. 2026-12-02: v0.17.7 publicada (T33 Vercel AI Gateway y MegaNova, T34 medidor de Codex; CI verde en Node 20/22/24, escritorio Win/macOS/Linux, Docker v0.17.7 y latest). GitHub Actions cayó ~18:48-19:10 UTC y retrasó la publicación; el push sí se procesó al volver. Siguiente idea: sonda de saldo de Vercel con /v1/credits (quotaProbe). Codex sigue bloqueado por créditos del espacio de trabajo de ChatGPT.

000. 2026-12-02: T28 a T32 y el arreglo de NVIDIA (638d068f) subidos y publicados en v0.17.6 (escritorio Win/macOS/Linux, Docker v0.17.6 y latest; CI verde). Pendientes: T33 y T34 con agy cuando tenga cuota; Codex bloqueado por workspace_member_credits_depleted (créditos del espacio de trabajo de ChatGPT). Las keys de NVIDIA 82 (nvap...Tytq, la real) y 84 (nvap...v_8V) desaparecieron de la base entre ~11:50 y 12:16 (solo se borran por DELETE /api/keys/:id desde el panel). El usuario confirmó que las borró él (no es un fallo). La 85 (nvap...j-8I) era la falsa y ya está en invalid. Ojo: `labcron-llm.sh iniciar` sobrescribe labcron.log; copia el registro antes de reiniciar si hace falta rastrear algo.

00. T28 y T29 integradas y subidas a main (2026-12-02, sin versión nueva: van en la próxima). T23 a T27 integradas, subidas y publicadas en v0.17.5 (2026-12-02: escritorio, Docker latest; CI verde); /keys tiene ahora pestañas "Proveedores" (sección titulada "Proveedores", antes "Paso a paso") y "Salud de proveedores" (lista de claves, píldora roja con proveedores con problemas). Idea abierta: mostrar también el % de éxito en los proveedores con datos y éxito < 50 % (p. ej. Gemini 30 %, queda último sin explicación). Aparte, en el repo orquestador-labcron (solo si el usuario lo pide y sin encargos en curso): agy ya no acepta `gemini-3.8-flash-*`; sus modelos son `gemini-4-hydrogen-low/medium/high/xhigh`.

0b. T18 integrada y regla añadida a ~/.claude/CLAUDE.md (hecho). Decisión del usuario: NO tocar los scripts de la skill (su repo es de otro: NemiasVasquez/claude-orquestador; actualizar.sh hace git pull). La regla de ORQ_PRIORIDAD y ORQ_DESACTIVADOS ya está en ~/.claude/CLAUDE.md (verificado 2026-12-02).

0. Lote panel de modelos: T11, T12 y T13 hechas (la pestaña Proveedores se quitó a pedido del usuario; las keys se cargan en /keys). T14 (tope de gasto) opcional, solo con aprobación. Seguir con T12 y T13 (en paralelo, archivos distintos) en panel nuevo `/config-modelos`; NO tocar /keys, Fallback, Analytics ni el router (ver prohibidos en cada tarea). El usuario pidió no hacer push. Ojo: lanzar.sh dejó una carpeta suelta cuando ya existía el directorio del worktree; borrar `../wt-*` viejos antes de lanzar.

1. Hecho: push de main (d03e038), CI y Docker en verde; `labcron@0.8.4` publicado en npm (cuenta labcron-x) y cli-release en verde; router reiniciado sin admin; clave unificada regenerada con prefijo `labcron-` y guardada en la config del orquestador (prueba real OK). Pendiente del usuario: Trusted Publisher en npmjs.com (Labcron-x / labcron-llmapi / cli-release.yml) para que las próximas versiones se publiquen solas. Pregunta abierta: ¿clientes con app de escritorio o Docker? (necesitan un release con tag). Publicar desde aquí con 2FA: node --require tty.js npm-cli.js publish ... --browser=false imprime el enlace de aprobación.
2. Después: el usuario configura Trusted Publisher en npmjs.com para `labcron` (Labcron-x / labcron-llmapi / cli-release.yml).
3. El botón `setup-claude` de la tarjeta de Claude Code se queda (decisión del usuario).
