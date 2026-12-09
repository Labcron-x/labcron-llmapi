# Reporte INV-T91 — Qué de `dsh-our-free-model` sirve al router Labcron

## Resumen / veredicto

`dsh-our-free-model` (OFM) es un plugin de proveedores de modelos para "DeepSeek Harness": un cliente que agrega 5 clases de carriles (gratis sin key, cuenta propia, key propia, suscripciones importadas, y un pool "EAC" del mantenedor), con gateway local OpenAI/Anthropic, compresión de tokens, cadenas de fallback, catálogo refrescado de upstream y un dashboard.

Hay **mucho que reutilizar legítimamente** (ingeniería de disponibilidad, presupuesto de razonamiento, clasificación de fallos, cadenas, métricas). Su **"carril gratis" central NO es reutilizable**: suplanta al cliente oficial de OpenCode para pasar un control de acceso del proveedor (lo detallo abajo con evidencia). Labcron ya rechazó explícitamente ese camino.

Recomendación: adoptar **una** pieza que Labcron no tiene (medición de disponibilidad/región desde la salida de red real del usuario) como módulo + guardrail de enrutamiento, y considerar dos mejoras menores (presupuesto de razonamiento por modelo, filtros de salida de comandos). No tocar el carril gratis, ni los trucos de fingerprint, ni la rotación de `device_id`, ni granjas de check-in.

**Líneas de base del proyecto:** ~13.500 líneas de `src/` JS plano, sin dependencias, MIT; 77 proveedores en registro; 10 canales de cuenta; gateway local en `127.0.0.1:18899`; 13 páginas de ajustes.

---

## 1) Qué es y cómo funciona

- **Componentes** (`docs/architecture.md:7-38`): `index.js` (host: registro de adaptadores, catálogo, ajustes, rutas web, ciclo del puerto de reenvío), `adapter/` (única costura hacia el kernel), `src/adapter.js` (adaptador de LLM que agrupa todos los carriles), `src/upstream.js` (identidad de la línea gratis), `src/stream.js` + `src/messages.js` (decodificación/normalización de 3 protocolos: chat/messages/responses), `src/effort.js` (presupuesto de razonamiento), `src/forward.js` (listener OpenAI-compatible), `src/providers/registry.json` (77 proveedores), `src/aggregate.js` (carril de keys), `src/combos.js` (cadenas), `src/route/classify.js` (fallos/cooldown), `src/token-saver/` (compresión), `src/store.js` (ledger), `src/probe.js`/`src/egress.js` (disponibilidad y salida de red), `client.js` (mitad navegador, bundle).
- **Flujo de una petición**: el kernel elige un modelo → `resolveModel`/`prepareCall` en `src/adapter.js` → se enruta por carril (gratis / EAC / Kilo / cuenta / agregado / combo) → se aplican *token savers* en un único punto (`payloadFor()`, `docs/architecture.md:54-58`) → se postea al upstream con el protocolo que declare (chat/messages/responses) → se normaliza el stream a `StreamChunk`.
- **Puerto local compatible OpenAI** (`README_EN.md:239`, `docs/features.md:79-81`, `src/forward.js:326`): `GET /v1/models`, `POST /v1/chat/completions`, `POST /v1/responses`, `POST /v1/messages` (Anthropic), `POST /v1/messages/count_tokens` (estimación local). Bind solo loopback, con key, heartbeat SSE y reenvío LAN opcional con key separada.

---

## 2) Inventario de carriles y clasificación

| Carril | Cómo se autentica | Clasificación | Evidencia |
|---|---|---|---|
| **Gratis (OpenCode Zen keyless)** | `Authorization: Bearer public` + UA forjado `opencode/latest/2.2.3/cli` + `x-opencode-session-id` con id `ses_` "acuñado" + 13 schemas de herramientas oficiales verbatim + prompt de CLI oficial; descubierto por MITM del cliente oficial | **Suplanta un cliente / evade control de acceso. NO reutilizar** | `src/o2a/version.js:13-16`; `src/o2a/headers.js:20-30`; `src/upstream.js:241-253`; `docs/free-lane-wire.md:1-14,49-65,103-120` |
| **Kilo (pool gratis)** | Sin key; gateway público `api.kilo.ai/api/gateway`, filtra `isFree` | **Oficial / legítimo** (pool anónimo del proveedor; avisa que los prompts pueden registrarse) | `src/kilo.js:13,59,110`; `README_EN.md:107,176`; `docs/features.md:15,275-281` |
| **10 canales de cuenta** (LobsterAI, Qoder, QoderCN, TRAE, Cline, Loomy, Raccoon, MiniMax Code, ZCode, Gemini) | Login del **usuario** (OAuth/device-flow) contra endpoints de app **privados** de cada vendor; pool local de cuentas y refresh tokens | **Cuenta propia (legítimo)**, pero son endpoints privados/OAuth no documentados; y hay extractos que **saltan controles** (ver fila siguiente) | `docs/features.md:29,47`; `docs/provider-gap-audit.md:9-15` |
| ↳ automatizaciones dentro de canales | `deriveCheckinDeviceId` cambia el `device_id` para "escapar" el límite de check-in por dispositivo; reclamación de créditos "one-click" | **Evade límites. NO reutilizar** | `src/accounts/providers/trae/product.js:364-388,43-44` |
| **EAC (pool del mantenedor)** | Gateway sellado (AES-256-GCM) con `signingSecret` empaquetado + HMAC-SHA256 por request + token por usuario vía login GitHub+star | **Legítimo, pero es infra del mantenedor**; no trasladable a Labcron sin operar ese pool; el "sealed" es reversible y no da confidencialidad | `src/eac.js:336-375`; `src/eac-user.js:1-11`; `docs/features.md:31-47` |
| **Agregado (key del usuario)** | `apiKey` por proveedor (61 `apikey`, 10 `free-tier`, 2 `oauth`, 4 `local`); OAuth/ADC "no manejables" | **Oficial / legítimo** | `src/providers/registry.json`; `src/aggregate.js:233,272`; `docs/features.md:51-61` |
| **Suscripciones importadas** | Lee credenciales CLI propias en `~/.codex/auth.json`, `~/.claude/.credentials.json`, `~/.gemini/oauth_creds.json` (import explícito) | **Oficial / legítimo** (credenciales del propio usuario) | `docs/privacy-and-network.md:37-43`; `src/subscriptions.js:16` |
| **Channel-pack (vendor Jet)** | Mismos canales de cuenta vía adaptadores TS empaquetados | Igual que canales de cuenta (cuenta propia, endpoints privados) | `docs/jet-channel-pack-upgrade.md:1-20`; `docs/pr97-reviewed-channels.md` |

**Nota clave para Labcron:** en `server/src/providers/index.ts:411-425` ya está documentado que el tier gratis de OpenCode responde `403 FreeTierError` a cualquier cliente que no sea el oficial, y que *reenviar las cabeceras del cliente OpenCode (#1204) se revirtió*. Es decir, **Labcron ya decidió no hacer lo que el carril gratis de OFM hace**.

---

## 3) Funciones legítimas reutilizables

| Función | Qué hace | Dónde |
|---|---|---|
| **Medir disponibilidad desde la salida real** | Ping sintético mínimo por modelo con sesión propia (evita contaminar cuota compartida), clasifica `available/region_blocked/throttled/unavailable/unknown`; detecta IP/país de salida vía echo | `src/probe.js:29-36,49,155-184,186,224`; `src/egress.js:412` |
| **Presupuesto real de razonamiento** | `effort → techo de tokens` **forzado** como `max_tokens` cuando el upstream ignora `reasoning_effort`; "factor de siempre-piensa" para modelos que no pueden apagar; usa menú declarado si existe | `src/effort.js:33-44,109,147,218` |
| **Refresco de catálogo + capacidades** | Re-lee la lista de upstream; fusiona con tabla local (contexto, output, visión, menú de esfuerzo); cache acotado, no snapshot crudo | `src/catalog.js:342-391,480,572`; `src/core/runtime.js:309-379,438-451` |
| **Token saver / RTK (compresión de salida de herramientas)** | Reescribe `tool_result` de git diff/status/log, grep/find/ls/tree, logs de build, dumps numerados; **fail-open**, nunca toca resultados con error, nunca agranda, idempotente | `src/token-saver/index.js:90`; `src/token-saver/compact/index.js:83-225`; `src/token-saver/compact/applyFilter.js:35-45` |
| **Ahorro de prompts + 5 respuestas locales** | Familias `caveman`/`ponytail` (default off); respuestas locales sin coste (quota probe, prefijo de comando, título, suggestion mode, filepaths) | `src/token-saver/prompts.js`; `src/local-optimize.js:221-340` |
| **Cadenas de fallback (`combo:`)** | Modelo virtual que resuelve a cadena ordenada; `fallback`/`round-robin`(sticky)/`smart`; intersección de capacidades; cambia **antes del primer token de contenido** | `src/combos.js:106,179` |
| **Clasificación de fallos / cooldown** | Vocabulario estable `kind/scope/retryability`, respeta Retry-After, backoff acotado | `src/route/classify.js:4-26,188,197`; `src/http.js:40-47,158-171` |
| **Ledger + dashboard + heatmap** | Samples acotados (400), TTFT/tps con **gate de credibilidad de ventana** (`decodeWindow`, descarta razonamiento no streameado), totales día/modelo, heatmap 17 semanas | `src/store.js:499-547,553,739`; `client.js` `Heatmap()` |
| **Diagnóstico de peticiones** | Correlación de saltos (`received/…/first_delta/generation_finished`), sin loguear cuerpos/cabeceras/claves | `src/forward.js:47-118` |
| **Gateway local OpenAI/Anthropic** | Forward local + `/v1/messages` + `count_tokens` local | `src/forward.js:326`; `docs/features.md:79-81` |

**Descartar explícitamente:** carril gratis OpenCode (fingerprint/UA/sesión acuñada/prompt oficial), rotación de `device_id` para check-in, reclamación automática de créditos, y cualquier "reenviar cabeceras de cliente X para pasar el filtro".

---

## 4) Comparación con Labcron

Labcron ya tiene un router muy completo: `server/src/services/router.ts:571-595` (estrategias `priority|balanced|smartest|fastest|reliable|custom|decision|labcron`), scoring bandit con guardrails `headroomFactor × rateLimitFactor` (`scoring.ts:1-49`), `ratelimit.ts` (cooldowns `heuristic/authoritative/credit/tier/checkin`), `fallback-loop.ts`, `health.ts`, `model-probe.ts`, `cooldown-probe.ts`, `provider-quota.ts`, `key-budget.ts`, `quota-forecast.ts`, `catalog-sync.ts`, `model-discovery.ts`, aprendizaje de límites/contexto embebido en `ratelimit.ts`, `model-groups.ts`, `compression/*`, `request-log.ts` + `routes/analytics.ts`, `routes/{proxy,responses,anthropic}.ts`.

| Función OFM | ¿Labcron ya la tiene? | Vale la pena |
|---|---|---|
| Auto-routing por bandit/estrategias | **Sí** (`router.ts:571-595`, `scoring.ts`) | — |
| Fiabilidad, health, cooldown, circuit-ish | **Sí y más fuerte** (`health.ts`, `ratelimit.ts`, `cooldown-probe.ts`, `fallback-loop.ts`) | — |
| Cuotas/rate-limit/aprendizaje | **Sí** (`ratelimit.ts`, `provider-quota.ts`, `key-budget.ts`, `learnLimitFromError`) | — |
| Catálogo + descubrimiento | **Sí** (`catalog-sync.ts`, `model-discovery.ts`) | — |
| Cadenas/fallback/virtual models | **Sí** (perfiles + `auto:<profile>` + `fallback-loop`; `model-groups.ts`) | Bajo |
| Compresión de tokens | **Sí** (`compression/pipeline.ts` + `engines/toolfilter.ts` con regla `search`) | Bajo (faltan filtros específicos git/build) |
| Dashboard/analytics/ledger | **Sí** (`request-log.ts`, `routes/analytics.ts`, `request_hourly`) | Bajo |
| Diagnóstico de peticiones | **Sí** (`request-log`, `logs.ts`, `attempt-trace`) | Bajo |
| Gateway OpenAI/Anthropic | **Sí** (`routes/proxy.ts`, `responses.ts`, `anthropic.ts`) | — |
| Kilo keyless | **Sí** (`providers/index.ts:375-392`) | — |
| Carril gratis OpenCode | **No, y a propósito** (`providers/index.ts:411-425`) | **No** (evasión) |
| Canales de cuenta OAuth | **No** | Medio (riesgo ToS alto; endpoints privados) |
| **Disponibilidad/región desde salida real** | **No** | **Alto** |
| **Presupuesto de razonamiento por modelo (menú vs escalera)** | Parcial (`sampling-params.ts` pasa `reasoning_effort`; falta escalera forzada + factor siempre-piensa) | **Medio** |
| Gate de credibilidad de velocidad (tok/s) | Parcial (mide ttfb/latencia, no descarta ventanas) | Medio |
| Filtros RTK git diff/status/build | Parcial (`toolfilter` genérico) | Medio/bajo |

---

## 5) Propuesta

### Módulo: `salida-egress` — "Disponibilidad real de salida"

**Qué hace:** desde la salida de red del propio usuario y por `key`, envía un ping sintético mínimo por modelo habilitado, lo clasifica en `EgressVerdict` (no solo "working/unavailable" como hoy) y lo expone al router y a health. Distingue *modelo no enrutado* (404), *bloqueo por región* (403 de política), *cuota/rate* (429), *carril cerrado* (403 tipo free-tier) y *transporte*. **No** rota salidas para evadir cuotas (eso se descarta).

**Archivos:**
- **Nuevo** `server/src/services/egress-availability.ts` (probe + classify + persistencia; reusa patrones de `model-probe.ts`).
- **Nueva migración** `server/src/db/migrations/20261208_000001_model_egress_verdict.ts` (tabla `model_egress_verdicts`: `platform, model_id, key_id, verdict, http_status, detail_code, egress_hash, probed_at_ms`; índice por `(platform,model_id,key_id,probed_at_ms)`).
- **Cambia** `server/src/services/model-state.ts` (exponer `regionBlocked`), `server/src/services/scoring.ts` (nuevo guardrail `availabilityFactor`), `server/src/services/router.ts` (skip/penalización), `server/src/routes/health.ts` (`POST /api/health/probe-egress`, `GET` veredictos), `server/src/services/model-listing.ts` (grupo opcional "limitado por región").

**Contrato/tipos:**
```ts
type EgressVerdict = 'available'|'region_blocked'|'throttled'|'unavailable'|'lane_locked'|'unknown';
interface EgressVerdictRow { platform; modelId; keyId; verdict; httpStatus?; detailCode; egressHash; probedAtMs; }
```

### Estrategia: "Labcron Auto · salida real"

No se añade un enum nuevo (evita romper el contrato `RoutingStrategy`): es un **flag opt-in** dentro de `labcron`/`balanced` que activa el guardrail. Reglas concretas:
1. `region_blocked` o `unavailable` del `key` activo → **excluir**; si no queda alternativa, servir anotando el motivo (no fallar en silencio).
2. `throttled` → reutilizar el `cooldown` de `ratelimit.ts` (no un sistema nuevo).
3. `available` fresco desde la misma salida → pequeño bonus.
4. Multiplicador `availabilityFactor ∈ {1.0 available, 0.5 unknown, 0.1 throttled, 0 unavailable/region}` sobre el base del bandit (igual que `headroomFactor`/`rateLimitFactor`).
5. Veredicto viejo (> N horas) = `unknown` (nunca bloquea por dato rancio); probe manual siempre permitido, probe de fondo con presupuesto y concurrencia limitada como `model-probe`.
6. Se suma a las estrategias existentes; no altera `priority` ni las claves manuales.

### Riesgos
- Detección de región requiere servicios echo de terceros (privacidad: usar país/ASN hasheado, no IP cruda).
- El ping gasta cuota mínima; requiere límites duros.
- Falsos `region_blocked` ocultarían modelos buenos → por eso "viejo=unknown" y "si no hay alternativa, servir".
- No arregla gates del lado del proveedor (p. ej. el `FreeTierError` de OpenCode sigue ahí).

### Costo estimado (tareas)
| ID | Tarea | Tamaño |
|---|---|---|
| T-91a | Migración + store de veredictos | S |
| T-91b | Servicio `egress-availability` + clasificador (reusa `parser de errores`) | M |
| T-91c | Guardrail/skip en `scoring.ts` + `router.ts` | M |
| T-91d | Rutas health + badge/grupo en panel (i18n 60 idiomas) | S/M |
| T-91e | Tests (unit + integración en `vitest` de server) | S/M |
| T-91f *(opcional)* | Escalera de presupuesto de razonamiento por modelo | M |
| T-91g *(opcional)* | Filtros RTK git diff/status/build en `compression/engines` | S |

### Atribución MIT
OFM es **MIT**; si se **adapta código** (clasificador, filtros), añadir cabecera de atribución + entrada en `LICENSES/`/`NOTICE` y conservar el aviso MIT. Recomendado **reimplementar a partir del comportamiento observado**, no copiar texto/estructura (coincide con la política clean-room ya usada por Labcron en `docs/provider-gap-audit.md:27-29`).

---

## 6) Dudas

1. ¿Labcron quiere **agrupar** modelos "limitados por región" en el selector o solo excluirlos del enrutado?
2. ¿Política de privacidad para guardar `egress_hash` (país/ASN)? ¿Se permite o solo en memoria?
3. Los **canales de cuenta OAuth** son cuentas propias pero sobre endpoints privados no documentados; ¿se exploran solo con API/partner documentado por el vendor? (recomiendo no tocarlos sin eso).
4. El carril **EAC** depende de infra del mantenedor (gateway + secret + login GitHub/star); no es reutilizable en Labcron sin operar ese servicio. ¿Descartado?
5. ¿Se prefiere el flag opt-in sobre `labcron`/`balanced` o un valor nuevo en `RoutingStrategy` (rompe contrato `router.ts:571`)?