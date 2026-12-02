export function contarProblemas(
  keys: { id: number; platform: string; status: string; groupLabel?: string | null }[],
  healthKeys: { id: number; status: string }[] | undefined,
): { proveedores: number; claves: number } {
  const healthStatus = new Map(healthKeys?.map(key => [key.id, key.status]))
  const proveedores = new Set<string>()
  let claves = 0

  for (const key of keys) {
    const status = healthStatus.get(key.id) ?? key.status
    if (status === 'healthy' || status === 'unknown') continue

    const proveedor = key.platform === 'custom'
      ? `custom|${key.groupLabel?.trim() ?? ''}`
      : `platform|${key.platform}`
    proveedores.add(proveedor)
    claves++
  }

  return { proveedores: proveedores.size, claves }
}
