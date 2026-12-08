<div align="center">

# Labcron LLM

**Más de 1.000 millones de tokens gratis al mes (y crece con las keys de tu equipo) · 103 proveedores · 438 modelos**
**Todo detrás de un solo endpoint `/v1` compatible con OpenAI, más cualquier endpoint propio compatible.**

Router local que junta los niveles gratuitos de decenas de proveedores de IA, guarda tus keys cifradas, elige el
mejor modelo disponible en cada petición y salta al siguiente proveedor cuando uno se queda sin cuota.

Licencia MIT ([LICENSE](LICENSE)) · [English](README.en.md)

</div>

---

## Contenido

1. [Qué es y por qué sirve](#1-qué-es-y-por-qué-sirve)
2. [Qué puedes hacer con Labcron LLM](#2-qué-puedes-hacer-con-labcron-llm)
3. [Instalación paso a paso](#3-instalación-paso-a-paso)
4. [Primer uso: cuenta, keys y clave unificada](#4-primer-uso-cuenta-keys-y-clave-unificada)
5. [Usarlo desde tus programas](#5-usarlo-desde-tus-programas)
6. [Conectar agentes de código (Claude Code, Codex, OpenCode...)](#6-conectar-agentes-de-código)
7. [Usarlo con el orquestador Labcron](#7-usarlo-con-el-orquestador-labcron)
8. [Modelos y estrategias de enrutamiento](#8-modelos-y-estrategias-de-enrutamiento)
9. [Mantenimiento: arrancar, detener, actualizar, respaldos](#9-mantenimiento)
10. [Problemas frecuentes](#10-problemas-frecuentes)
11. [Límites y uso responsable](#11-límites-y-uso-responsable)

---

## 1. Qué es y por qué sirve

Casi todos los laboratorios de IA dan un nivel gratuito: algunos millones de tokens o miles de peticiones al día.
Uno solo se queda corto. **Sumados, dan más de 1.000 millones de tokens gratis al mes**, repartidos en 103 proveedores y
438 modelos (modelos pequeños y rápidos, y otros bastante capaces).

Usarlos a mano es pesado: 103 SDK distintos, 103 límites distintos, 103 puntos donde algo puede fallar. Labcron LLM lo
resuelve con **un solo endpoint**: apuntas cualquier cliente de OpenAI a tu servidor local y él reparte las
peticiones entre los proveedores para los que agregaste keys.

```
Tu app / agente ──▶ http://localhost:3001/v1 ──▶ Labcron LLM ──▶ Groq · Cerebras · Google · OpenRouter · Mistral · NVIDIA · ...
                       (una sola clave)          elige modelo,     (si uno da 429 o falla, prueba el siguiente)
                                                 cuenta cuotas
```

> Las cifras (tokens, proveedores, endpoints) son las del catálogo público del proyecto original y cambian cada
> semana. Tu capacidad real depende de **cuántas keys de proveedores agregues**.

## 2. Qué puedes hacer con Labcron LLM

| Función | Qué te permite |
|---|---|
| **Todas las APIs de estilo OpenAI** | `/v1/chat/completions`, `/v1/responses` (lo que usa Codex CLI), `/v1/completions` (autocompletado), `/v1/embeddings`, `/v1/images/generations`, `/v1/videos/generations`, `/v1/audio/speech`, `/v1/audio/transcriptions` y `/v1/models`, con y sin streaming |
| **API de Anthropic** | `/v1/messages`: **Claude Code** y los SDK de Anthropic funcionan contra tu grupo de modelos gratis |
| **API de Gemini y de Ollama** | `/v1beta` para Gemini CLI; emulación de Ollama para Zed, JetBrains y clientes de modelos locales |
| **Endpoints propios** | Agrega cualquier servidor compatible con OpenAI (Ollama, LM Studio, llama.cpp, vLLM o una pasarela remota) para chat, embeddings, imágenes o audio |
| **Llamadas a herramientas** | `tools` de estilo OpenAI entre proveedores (rescata llamadas escritas en texto plano), `response_format`, `seed`, `logprobs` y más parámetros |
| **Enrutamiento inteligente** | Seis estrategias (`auto:smart`, `auto:fast`, ...). Puntaje en vivo de velocidad, capacidad y fiabilidad. Si un modelo da 429/5xx, reintenta con el siguiente, con enfriamiento y rotación de keys |
| **Perfiles y cadenas** | Cadenas de respaldo con nombre (por ejemplo una para código y otra para visión), elegibles desde el panel o por petición con `auto:<perfil>` |
| **Perfiles de modelos** (`/perfiles-modelos`) | Perfiles con nombre; arrastra los modelos para ordenarlos (el primero es el principal). Tarjeta **Estado** y pestaña **Rendimiento**: ranking por proveedor, modelo o key con tasa de éxito, latencia p50/p95, costo estimado (catálogo de precios verificado; rango mín–máx), costo por 1.000 éxitos y pesos ajustables, más el motivo de cada fallo (cuota agotada, saturado, tiempo agotado, modelo retirado, key rechazada, respuesta vacía) |
| **Alta de keys guiada** (`/keys` → Proveedores) | Paso a paso por proveedor; Top 10 gratis por rendimiento; listas Free y Pagados (Claude, DeepSeek, Grok y Kimi como endpoints propios); pestaña **Salud de proveedores**; prueba real de cada key (una key falsa queda Inválida); borrar escribiendo BORRAR |
| **Modelos retirados** | El router apaga solo los modelos que el proveedor da por retirados (410, o 404 "no longer available" confirmado dos veces) y no los vuelve a encender al sincronizar el catálogo; se reactivan a mano |
| **Orquestador** (`/orquestador`) | Medidores de límite de Claude y Codex (5 h y semanal), seguir la misma conversación con modelos gratis, abrir el orquestador en una terminal nueva, usar un perfil de modelos y prioridad de agentes. [Más](#7-usarlo-con-el-orquestador-labcron) |
| **Inicio** (`/inicio`) | Lo que abre el ícono Labcron del instalador de Windows: abrir Claude, Claude gratis (Labcron) u orq-code (Codex) en una terminal sobre un proyecto, estado del router y lista de lo que falta instalar o configurar, con un botón que abre el instalador para completarlo. Al abrirla revisa si hay versiones nuevas del router, las skills, Claude Code, Codex, OpenCode y Gemini, y pregunta si actualizar o no |
| **Agentes** (`/agents`) | Botón **Configurar** que escribe la configuración del agente (con copia de seguridad; la clave nunca se muestra) y **Abrir Codex con Labcron** |
| **Control de cuotas por key** | Contadores RPM/RPD/TPM/TPD por proveedor, modelo y key, que aprenden los límites reales para no pasarse nunca |
| **Fusion** | El modelo virtual `fusion` manda tu pregunta a varios modelos gratis en paralelo y un modelo juez combina una sola respuesta |
| **Sesiones fijas** | Una conversación se queda en el mismo modelo 30 minutos; si tiene que cambiar, pasa una nota de contexto al nuevo |
| **Compresión de prompts** (opcional) | Quita duplicados, filtra la salida de herramientas y recorta contexto viejo para gastar menos tokens |
| **Seguridad** | Keys cifradas con AES-256-GCM en SQLite. Tus apps solo ven una clave unificada |
| **Panel de control** | Keys, orden de la cadena, área de pruebas (playground) y analítica p50/p95/TTFT de 24 h a 90 días, en 60 idiomas (español incluido) |
| **Servidor MCP** | ChatGPT y otros clientes MCP pueden pedirle respuestas, listar modelos y ver el estado en `/mcp`. Documentación interactiva de la API en `/v1/docs` |
| **Catálogo que se actualiza solo** | Baja dos veces al día un catálogo firmado con modelos nuevos y cambios de cuota. La versión gratuita recibe el resumen mensual (los modelos llegan unos 30 días después) |
| **Operación** | Caché de respuestas opcional, respaldos cifrados, revisión periódica de keys, importar y exportar keys en bloque |
| **Liviano** | Funciona donde corra Node 20-24: Windows, macOS, Linux, incluso una Raspberry Pi (~40 MB de RAM en reposo) |

### Módulo REA (opcional)

[REA](https://github.com/morluto/rea) (MIT, de morluto) agrega ingeniería inversa: analiza binarios y aplicaciones
y expone herramientas `rea__*`. La página **`/rea`** muestra su estado, lo compila, conecta tus agentes, hace un
análisis rápido de una carpeta o de un `.asar` y enciende el interruptor MCP. Ese interruptor viene **apagado por
defecto**, solo atiende pedidos locales y, al apagarlo, REA se detiene. Se compila aparte con `npm run rea:build` y
pide Node exacto `^22.23.4 || ^24.22.1 || >=26.12.1`; no va en Docker ni en la app de escritorio. Ojo: suma unas
270 herramientas al contexto de cada agente conectado. Guía: [docs/rea.md](docs/rea.md).

## 3. Instalación paso a paso

Elige **una** de estas formas.

### Opción A: con el orquestador Labcron (recomendada si usas Claude Code)

Si ya tienes el [orquestador Labcron](https://github.com/Labcron-x/orquestador-labcron) en `~/.claude/skills/orquestar-agentes`:

```bash
bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh instalar
```

Este comando clona este repo en `~/labcron-llmapi`, baja un Node 22 portátil si el tuyo no sirve (no toca el que
tienes), compila, instala OpenCode, lo conecta y arranca el router. Sigue en la [sección 4](#4-primer-uso-cuenta-keys-y-clave-unificada).

### Opción B: Windows, a mano

Requisitos: [Git](https://git-scm.com/download/win) y [Node.js 22 LTS](https://nodejs.org/) (sirve cualquier versión
de la 20 a la 24; **la 25 o superior no funciona**).

```powershell
git clone https://github.com/Labcron-x/labcron-llmapi.git
cd labcron-llmapi
npm install
$k = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
"ENCRYPTION_KEY=$k`nPORT=3001`nHOST=127.0.0.1" | Out-File -Encoding utf8 .env
npm run build
```

Luego haz doble clic en **`iniciar-labcron.cmd`**. Se abre http://localhost:3001.

### Opción C: macOS / Linux, a mano

```bash
git clone https://github.com/Labcron-x/labcron-llmapi.git
cd labcron-llmapi
npm install
printf "ENCRYPTION_KEY=%s\nPORT=3001\nHOST=127.0.0.1\n" "$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')" > .env
npm run build
bash iniciar-labcron.sh
```

### Opción D: Docker

```bash
git clone https://github.com/Labcron-x/labcron-llmapi.git
cd labcron-llmapi
cp .env.example .env      # pon tu ENCRYPTION_KEY (64 caracteres hex)
docker compose up -d
```

> **Guarda bien tu `ENCRYPTION_KEY`.** Con ella se cifran tus keys. Si la pierdes o la cambias sin rotarla, las
> keys guardadas dejan de servir. Nunca subas `.env` a un repo.

## 4. Primer uso: cuenta, keys y clave unificada

**Paso 1. Crear tu cuenta local.** Abre http://localhost:3001 y crea usuario y contraseña. La cuenta solo existe en
tu PC. Si entras desde otro equipo, pide un código de configuración que aparece en el registro del servidor.

**Paso 2. Agregar keys gratis de proveedores.** En la página **Keys**, pulsa *Add key*, elige el proveedor y pega la
key. Cada key suma su cuota al grupo. Para empezar:

| Proveedor | Dónde sacar la key gratis | Bueno para |
|---|---|---|
| Groq | https://console.groq.com/keys | muy rápido, código |
| Cerebras | https://cloud.cerebras.ai | muy rápido, modelos grandes |
| Google AI Studio | https://aistudio.google.com/apikey | Gemini, contexto largo, visión |
| OpenRouter | https://openrouter.ai/keys | decenas de modelos `:free` |
| Mistral | https://console.mistral.ai | código (Codestral), general |
| NVIDIA | https://build.nvidia.com | muchos modelos abiertos |
| Vercel AI Gateway | desde el formulario de Keys | $5 de crédito cada 30 días en parte de sus modelos |
| MegaNova AI | desde el formulario de Keys | cuota diaria gratis, modelos chicos |
| Cloudflare, Cohere, Z.ai, HuggingFace... | desde el formulario de Keys | ver el catálogo |

Con *Test* compruebas cada key. La lista completa, con los límites de cada modelo, está en la página **Modelos** del panel.

> 👥 **¿Trabajas en equipo?** Cada persona puede agregar su propia key del mismo proveedor: el panel suma la cuota de todas y reparte las peticiones entre ellas. Más personas, más tokens para todos. Usa solo keys de cuentas propias de cada integrante: los proveedores no permiten varias cuentas gratis de una misma persona.

**Paso 3. Ordenar la cadena de respaldo** (opcional). En **Fallback Chain**, arrastra los modelos en el orden que
prefieras. `auto` sigue ese orden; las estrategias `auto:*` lo ignoran y ordenan por puntaje.

**Paso 4. Copiar tu clave unificada.** Está en el encabezado de la página **Keys** y empieza con `labcron-` (las claves antiguas con otro prefijo siguen funcionando). Es
la **única** clave que usan tus programas. No la confundas con la licencia premium (`fla_...`).

**Paso 5. Probar.** En el **Playground** del panel, o desde la terminal:

```bash
curl http://localhost:3001/v1/chat/completions \
  -H "Authorization: Bearer labcron-TU-CLAVE" \
  -H "Content-Type: application/json" \
  -d '{"model":"auto","messages":[{"role":"user","content":"Hola, ¿qué modelo eres?"}]}'
```

## 5. Usarlo desde tus programas

Cualquier cliente de OpenAI sirve: cambia la URL base a `http://localhost:3001/v1` y usa tu clave unificada.

**Python**
```python
from openai import OpenAI
cliente = OpenAI(base_url="http://localhost:3001/v1", api_key="labcron-TU-CLAVE")
r = cliente.chat.completions.create(model="auto", messages=[{"role": "user", "content": "Resume esto en 3 líneas: ..."}])
print(r.choices[0].message.content)
```

**JavaScript / TypeScript**
```js
import OpenAI from "openai";
const cliente = new OpenAI({ baseURL: "http://localhost:3001/v1", apiKey: "labcron-TU-CLAVE" });
const r = await cliente.chat.completions.create({ model: "auto:fast", messages: [{ role: "user", content: "Hola" }] });
console.log(r.choices[0].message.content);
```

**Otras cosas que puedes pedir**
- Embeddings: `POST /v1/embeddings` con `"model": "auto"`.
- Imágenes: `POST /v1/images/generations`. Voz: `POST /v1/audio/speech`. Transcripción: `POST /v1/audio/transcriptions`.
- Modelos que puedes usar ahora: `GET /v1/models?available=true`.
- Documentación interactiva: http://localhost:3001/v1/docs

## 6. Conectar agentes de código

La CLI incluida configura cada agente con un comando: lee tu catálogo, respalda tu config y la combina.

```bash
npx labcron setup-claude   --url http://localhost:3001 --api-key labcron-TU-CLAVE   # Claude Code
npx labcron setup-opencode --url http://localhost:3001 --api-key labcron-TU-CLAVE   # OpenCode
npx labcron setup-qwen     --url http://localhost:3001 --api-key labcron-TU-CLAVE   # Qwen Code
npx labcron launch-codex   --url http://localhost:3001 --api-key labcron-TU-CLAVE   # Codex, sin guardar la clave
```

También hay comandos para Cline, Roo Code, Continue, Aider, Goose, Kilo Code, Crush y otros (`setup-<agente>`;
todos aceptan `--dry-run` para ver antes qué harían). Para Cursor u otro cliente compatible con OpenAI: URL base
`http://localhost:3001/v1` y tu clave unificada. Lista completa: [docs/en/clients/02-supported-agents.md](docs/en/clients/02-supported-agents.md).

## 7. Usarlo con el orquestador Labcron

El [orquestador Labcron](https://github.com/Labcron-x/orquestador-labcron) es una skill de Claude Code: Claude reparte
el trabajo entre agentes de CLI. Con este router, el agente **`labcron`** trabaja con cuota gratis que no se acaba.

```bash
S=~/.claude/skills/orquestar-agentes/scripts
bash $S/labcron-llm.sh instalar          # 1. instala, configura y arranca
bash $S/labcron-llm.sh panel             # 2. cuenta local + keys de proveedores
bash $S/labcron-llm.sh clave labcron-TU-CLAVE   # 3. guarda la clave unificada
bash $S/labcron-llm.sh prueba            # 4. comprueba (✔ en todo y "respuesta: OK")
```

Después, Claude lo usa solo cuando los demás agentes se quedan sin cuota, o cuando tú se lo pides ("usa labcron").
Si el router está apagado, el agente lo arranca solo. A mano: `lanzar.sh labcron <ID>` o
`consultar.sh labcron "<pregunta>"`. Guía completa: `guias/labcron-llm.md` del orquestador.

La página **`/orquestador`** del panel reúne lo mismo sin editar archivos: medidores de límite de Claude y Codex
(ventana de 5 h y semanal), **Seguir con Labcron** para continuar la misma conversación con modelos gratis, abrir el
orquestador en una terminal nueva y elegir un perfil de modelos para las sesiones que lances desde el panel. Su lista
**Prioridad de agentes** se arrastra y se guarda como `ORQ_PRIORIDAD` y `ORQ_DESACTIVADOS` en
`~/.config/orquestar-agentes/config`, sin tocar el resto del archivo.

## 8. Modelos y estrategias de enrutamiento

| Valor de `model` | Qué hace |
|---|---|
| `auto` | Sigue tu cadena de respaldo en orden |
| `auto:smart` | Prefiere los modelos más inteligentes (recomendado para código) |
| `auto:fast` | Prefiere velocidad y menor tiempo hasta el primer token |
| `auto:balanced` | Mezcla por defecto: fiabilidad primero, luego velocidad e inteligencia |
| `auto:reliable` | Prefiere los modelos con más éxito reciente |
| `auto:<perfil>` | Usa la cadena de un perfil creado en el panel (por ejemplo `auto:coding`) |
| `fusion` | Varios modelos responden en paralelo y un juez los combina |
| `<id-de-modelo>` | Fija un modelo concreto (ver `/v1/models`) |

## 9. Mantenimiento

| Tarea | Cómo |
|---|---|
| Arrancar | `iniciar-labcron.cmd` (Windows), `bash iniciar-labcron.sh`, o `labcron-llm.sh iniciar` con el orquestador |
| Detener | Cerrar la ventana, o `labcron-llm.sh detener` |
| Actualizar | `git pull && npm install && npm run build`, y reiniciar (o `labcron-llm.sh actualizar`) |
| Respaldos | Panel → Keys → sección de respaldos (cifrados). La base está en `server/data/` |
| Rotar la clave de cifrado | Ver [docs/en/install/01-install.md](docs/en/install/01-install.md#rotating-the-encryption-key) |
| Modo desarrollo | `npm run dev`: panel con recarga en caliente en :5173 y API en :3001 |

## 10. Problemas frecuentes

| Síntoma | Solución |
|---|---|
| `npm install` falla con `better-sqlite3` | Usas Node 25 o superior. Instala Node 22 LTS o usa la opción A, que baja uno portátil |
| `401 Invalid API key` | Usa la clave unificada `labcron-...` del encabezado de Keys, no la licencia `fla_...` |
| `All models exhausted` | Todas tus keys llegaron a su límite. Agrega keys de más proveedores o espera al reinicio de cuota |
| Puerto 3001 ocupado | Cambia `PORT` en `.env` (y `LABCRON_URL` en la config del orquestador) |
| En Windows aparece "ERROR: El sistema no ha podido encontrar la clave... del Registro" | Es la detección de proxy de Windows; no afecta al router |
| No puedo entrar desde otro equipo | Por defecto escucha solo en `127.0.0.1`. Para tu red local usa `HOST=0.0.0.0`, solo en una red de confianza |

## 11. Límites y uso responsable

- Es **local y para una sola persona**: tus keys se quedan cifradas en tu PC y las peticiones van directo a los
  proveedores que activaste.
- Respeta los términos de cada proveedor. Los niveles gratuitos pueden cambiar o desaparecer sin aviso, y algunos
  usan tus datos para entrenar: no mandes información sensible a proveedores que no la protejan.
- Los modelos gratuitos son buenos, pero no reemplazan a los más potentes en tareas críticas. Revisa lo que generan.

---

Licencia MIT, ver [LICENSE](LICENSE).
