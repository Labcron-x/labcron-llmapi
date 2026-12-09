# INV-T91 — Qué sirve de dsh-our-free-model para el router Labcron (módulo y estrategia, solo lo legítimo)

**Modo:** lectura
**Archivos permitidos:** ninguno (solo el reporte)
**Agente / modelo:** opencode

## Contexto

El usuario pidió revisar https://github.com/Ebony-Vinyl/dsh-our-free-model (MIT; plugin de «dsh», DeepSeek Harness)
para ver qué le sirve a su router Labcron (este repo) y, si conviene, diseñar un **módulo** y una **estrategia de
enrutamiento**. La copia del proyecto está en `./_ext/dsh-our-free-model/` (sin `vendor/` ni `.git`). Léela; no la
ejecutes ni instales nada de ahí.

**Límite claro:** su «carril gratis sin key» se basa en **imitar al cliente oficial de OpenCode** para pasar el filtro
de opencode.ai (`docs/free-lane-wire.md`: IDs de sesión «acuñados», huella falsa de herramientas `bash`/`read`,
User-Agent reescrito, MITM para copiar el tráfico). Eso evade un control de acceso del proveedor: **no lo propongas ni
lo describas como implementable** en Labcron. Igual con cualquier otro carril que funcione suplantando a un cliente,
reutilizando sesiones/tokens ajenos o saltando límites. Sí cuenta todo lo legítimo: APIs gratuitas oficiales,
proveedores con key del usuario, ideas de producto y de ingeniería.

## Preguntas

1. **Qué es y cómo funciona** (`README_EN.md`, `AGENTS.md`, `docs/architecture.md`, `docs/features.md`, `src/`,
   `server/`, `worker/`): componentes, flujo de una petición, el puerto local compatible con OpenAI.
2. **Inventario de carriles/proveedores** (busca en `src/`, `docs/` — p. ej. `oc-free-transport.md`,
   `issue-1055-trae-auth-routing.md`, `eac-*`, `jet-channel-pack-upgrade.md`, `catalog/`, `feed/`): por cada uno,
   tabla con *cómo se autentica* y la clasificación **oficial/legítimo** vs **suplanta un cliente / salta un control**,
   con la evidencia (archivo:línea).
3. **Funciones legítimas reutilizables**, por ejemplo: medir disponibilidad desde la salida de red del usuario,
   presupuesto real de razonamiento por modelo, refresco del catálogo, ahorro de tokens («saver»), «lane exits»,
   preferencias/picks, ledger, mapa de calor, diagnóstico de peticiones, compatibilidad de mensajes de herramientas
   (`docs/gateway-tool-message-compat.md`). Para cada una: qué hace y dónde está.
4. **Comparación con Labcron**: mira lo que ya tenemos (`server/src/services/` — enrutamiento y estrategias como
   «Labcron Auto», fiabilidad, cuotas, catálogo, `catalog-sync`, `learn-limits`, `learn-context-window`, proveedores
   en `server/src/providers/` o similar). Tabla: función → ¿Labcron ya la tiene? (archivo) → vale la pena (alto/medio/bajo).
5. **Propuesta**: si conviene, **un módulo** (nombre, qué hace, archivos nuevos/cambiados, contrato de API/tipos,
   datos en la base) y **una estrategia de enrutamiento** (reglas concretas, cómo se suma a las existentes) usando solo
   lo legítimo. Si nada vale la pena, dilo. Riesgos, costo estimado (tareas T-xx con tamaño S/M/L) y atribución MIT si
   se adapta código.

## Reporte

`docs/agentes/reportes/INV-T91.md` en español, directo, con tablas. Máximo ~250 líneas.
