# INV-T106 — ¿Puede Strata correr otros modelos (Qwen3.5 9B/12B…) además de Qwen4-35B-A3B?

**Modo:** lectura (no edites nada del repo; tu respuesta queda como reporte)
**Agente sugerido:** opencode (con Tavily/Context7 para la web)

## Contexto
Labcron integra el motor local **Strata** (`server/src/services/motor-strata.ts`; tarjeta «Motor Local Strata ·
Qwen4-35B-A3B» en el panel). Hoy solo ofrece 3 paquetes del mismo modelo: Compact 11,2 GB, Balanced 22,1 GB, Ultra
27,4 GB (`motor-strata.ts` ~línea 190-230: `evaluarPaquetes`, cabe/justo/no cabe). Strata reparte el modelo entre VRAM,
RAM y disco (MoE: expertos fuera de la GPU). En la PC del usuario: RTX 5060 8 GB, 32 GB RAM.
- Strata instalado en `%LOCALAPPDATA%\Strata` (`C:\Users\Labcron\AppData\Local\Strata`): Python propio en
  `...\python\python.exe` y `strata.py` (busca la raíz exacta en `strataRoot()` de motor-strata.ts). Datos en
  `D:\Strata-data\models\qwen4-35b-a3b` y `D:\Strata-data\packs\qwen4-35b-a3b-compact`.
- Proyecto: https://github.com/Niko1221/Strata (instalador `releases/latest/download/install.ps1`).
- Aparte, Labcron ya tiene el módulo **Modelos locales** (`/locales`, llama.cpp, `server/src/services/` y
  `server/src/data/modelos-locales.json`) que baja GGUF de Hugging Face (incluye familia Qwen3.5).

## Preguntas (responde con evidencia: archivo/línea, comando o URL)
1. ¿Strata soporta otros modelos además de qwen4-35b-a3b? Revisa `strata.py --help` y subcomandos (puedes correr
   comandos de ayuda/listado que NO descarguen ni enciendan nada), el código de Strata (catálogo de modelos/paquetes,
   formato de los packs, si acepta GGUF o safetensors arbitrarios, si solo MoE) y el repo/README/issues/releases de
   GitHub. ¿Hay paquetes publicados de Qwen3.5 (9B, 12B, 14B, 27B…) u otros (Gemma 4, gpt-oss, Nemotron…)?
2. Si no hay paquetes listos: ¿se puede **construir** un pack de otro modelo con las herramientas de Strata (comando,
   requisitos, tiempo, espacio)? ¿O solo el autor los publica?
3. ¿Puede correr **dos modelos a la vez** (dos procesos/puertos) o uno solo? ¿Cómo se elige el modelo al lanzar
   (`launch` y sus flags)?
4. Para cada modelo candidato que sí sea posible, estima si cabe en tarjetas de **6, 8 y 12 GB** con 16-32 GB de RAM,
   usando la lógica de Strata (VRAM + RAM + disco) y su velocidad esperada si hay datos.
5. Comparación honesta: para modelos densos (no MoE) como Qwen3.5 9B/12B, ¿Strata aporta algo frente a llama.cpp
   (módulo `/locales` que ya existe, con descarga de Hugging Face y reparto CPU/GPU con `--n-gpu-layers`)?
6. Recomendación concreta: qué conviene agregar al panel (y dónde: tarjeta Strata con selector de modelo, o catálogo de
   `/locales`), con la lista de modelos que cubren tarjetas de 6-12 GB, y qué cambios de código implicaría a grandes rasgos.

## Entrega
Reporte en tu respuesta final (queda en `docs/agentes/reportes/INV-T106.md`): hallazgos con evidencia, tabla de modelos
(nombre, tamaño, tipo dense/MoE, motor posible, cabe en 6/8/12 GB) y recomendación. Nada de editar código.
