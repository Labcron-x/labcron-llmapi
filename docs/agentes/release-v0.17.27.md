> **Test release for Windows only / Versión de prueba solo para Windows.** Mac and Linux stay on v0.17.25 / Mac y Linux siguen en v0.17.25. Apps do not update to it automatically / Las apps no se actualizan solas a esta versión.

## Show and edit each key's account / Mostrar y editar la cuenta de cada key

### What's changed
- **API Keys → Providers**: each key can carry an **account**, the email or username of the provider account it belongs to. Providers do not reveal it, so you type it once. It shows next to the key (`sk-…yAAA - you@example.com`). Use the pencil next to it to add or change it, and leave it empty to remove it.
- **Paste key**: an optional **Account** field when you paste a new key.
- **Saved on the server**: the account is stored with each key (new `api_keys.account` column), so it survives restarts. Choosing models for a paid provider keeps it.
- Also includes the per-key on/off switch from v0.17.26.

### Notes
- Database migration: the keys table gets an `account` column. Existing keys start with no account. The npm package `labcron` (CLI) is unchanged.
- No Docker image for this test release.

---

### Novedades
- **API Keys → Proveedores**: cada key puede llevar su **cuenta**, el correo o usuario de la cuenta del proveedor a la que pertenece. Los proveedores no la revelan, así que la escribes una vez. Se ve junto a la key (`sk-…yAAA - tu@correo.com`). Con el lápiz de al lado la agregas o la cambias; déjala vacía para quitarla.
- **Pegar key**: un campo opcional **Cuenta** al pegar una key nueva.
- **Guardada en el servidor**: la cuenta se guarda con cada key (columna nueva `api_keys.account`) y no se pierde al reiniciar. Elegir los modelos de un proveedor de pago la conserva.
- También trae el interruptor para encender y apagar cada key de la v0.17.26.

### Notas
- Migración de base de datos: la tabla de keys gana la columna `account`. Las keys que ya tenías empiezan sin cuenta. El paquete npm `labcron` (CLI) no cambia.
- Esta versión de prueba no tiene imagen de Docker.
