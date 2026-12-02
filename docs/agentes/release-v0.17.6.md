## Real API key checks and safer key removal / Comprobación real de API keys y borrado seguro

### What's changed
- **Keys are really checked**: some providers (NVIDIA NIM, for example) answer their model list to anyone, so a fake key used to show up as **Correct**. Now, when a provider's model list is public, the key is checked with a one-token streamed request to up to five small models at once: a refused key turns **Invalid** (red) in under a second, and a good key turns **Correct** as soon as one model accepts it. Slow or busy models no longer leave good keys unchecked. A verified key is not re-checked this way for 24 h.
- **Delete a key by typing BORRAR**: in `/keys` → **Providers**, every key row has a trash button. Deleting asks you to type **BORRAR**; Cancel never deletes. The **Provider health** tab (single and bulk delete) now asks for the same confirmation.
- **Honest message when you save a key**: after saving, the message waits for the check and says "key verified", "<provider> rejected the key" or "saved, not verified yet" instead of always showing green.
- **"Add another key"** adds a new key (it no longer replaces the existing one) and every key shows in its own row; a label that just repeats the provider name is hidden.
- **Models page** (`/models/chat`): the remaining monthly tokens are shown in a large number; the header wraps under the title on narrow screens.

### Notes
- No database migrations. The npm package `labcron` (CLI) is unchanged.
- Update an existing install with `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (or `git pull && npm install && npm run build` and restart). Desktop installs update through the app or the installers below. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.

---

### Qué cambia
- **Las keys se comprueban de verdad**: algunos proveedores (por ejemplo NVIDIA NIM) entregan su lista de modelos a cualquiera, así que una key falsa salía **Correcta**. Ahora, cuando la lista de modelos de un proveedor es pública, la key se prueba con un pedido de 1 token en streaming a hasta cinco modelos chicos a la vez: si el proveedor la rechaza queda **Inválida** (rojo) en menos de un segundo, y una key buena queda **Correcta** en cuanto un modelo la acepta. Los modelos lentos u ocupados ya no dejan sin verificar una key buena. Una key verificada no se vuelve a probar así durante 24 h.
- **Borrar una key escribiendo BORRAR**: en `/keys` → **Proveedores**, cada key tiene un botón de papelera. Para borrar hay que escribir **BORRAR**; Cancelar nunca borra. La pestaña **Salud de proveedores** (borrado de una key y en lote) pide la misma confirmación.
- **Mensaje real al guardar una key**: después de guardar, el mensaje espera la comprobación y dice "key verificada", "<proveedor> rechazó la key" o "guardada, todavía sin verificar", en vez de salir siempre en verde.
- **"Añadir otra key"** suma una key nueva (ya no reemplaza la que había) y cada key se ve en su propia fila; se oculta la etiqueta que solo repite el nombre del proveedor.
- **Página de modelos** (`/models/chat`): los tokens restantes del mes se ven en un número grande; en pantallas angostas la cabecera baja debajo del título.

### Notas
- Sin migraciones de base de datos. El paquete npm `labcron` (CLI) no cambia.
- Para actualizar una instalación existente: `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar` (o `git pull && npm install && npm run build` y reiniciar). Las instalaciones de escritorio se actualizan desde la app o con los instaladores de abajo. Docker: `docker pull ghcr.io/labcron-x/freellmapi:latest`.
