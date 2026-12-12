export type Partes = { modelo: string | null; esfuerzo: string | null }
export const SUFIJO_ESFUERZO = /-(minimal|low|medium|high|xhigh|max)$/

const CON_ARROBA = new Set(['codex', 'opencode', 'labcron'])

export function separar(id: string, valor: string | null): Partes {
  if (valor === null) return { modelo: null, esfuerzo: null }
  if (CON_ARROBA.has(id)) {
    const corte = valor.lastIndexOf('@')
    if (corte === -1) return { modelo: valor, esfuerzo: null }
    return { modelo: valor.slice(0, corte) || null, esfuerzo: valor.slice(corte + 1) || null }
  }
  if (id === 'agy') {
    const sufijo = SUFIJO_ESFUERZO.exec(valor)
    if (!sufijo) return { modelo: valor, esfuerzo: null }
    return { modelo: valor.slice(0, -sufijo[0].length), esfuerzo: sufijo[1] }
  }
  return { modelo: valor, esfuerzo: null }
}

export function unir(
  id: string,
  partes: Partes,
  opciones?: { predeterminado?: string | null; esfuerzosDeFam?: string[] },
): string | null {
  const { modelo, esfuerzo } = partes
  if (CON_ARROBA.has(id)) {
    if (modelo === null) {
      if (esfuerzo === null) return null
      return id === 'codex' ? `@${esfuerzo}` : null
    }
    return esfuerzo === null ? modelo : `${modelo}@${esfuerzo}`
  }
  if (id === 'agy') {
    let familia = modelo
    if (familia === null) {
      if (esfuerzo === null) return null
      familia = separar('agy', opciones?.predeterminado ?? null).modelo
      if (familia === null) return null
    }
    if (esfuerzo !== null) return `${familia}-${esfuerzo}`
    const disponibles = opciones?.esfuerzosDeFam ?? []
    const porDefecto = disponibles.includes('medium') ? 'medium' : disponibles[0]
    return porDefecto ? `${familia}-${porDefecto}` : familia
  }
  return modelo
}

export function opcionesModelo(
  id: string,
  lista: { modelos: string[]; razonamientos?: Record<string, string[]> },
): string[] {
  if (id !== 'agy') return lista.modelos
  const familias: string[] = []
  const agregar = (familia: string | null) => {
    if (familia && !familias.includes(familia)) familias.push(familia)
  }
  for (const familia of Object.keys(lista.razonamientos ?? {})) agregar(familia)
  for (const modelo of lista.modelos) agregar(separar('agy', modelo).modelo)
  return familias
}

export function esfuerzosDe(
  id: string,
  modelo: string | null,
  lista: { razonamientos?: Record<string, string[]>; predeterminadoCli?: string },
  predeterminado?: string | null,
): string[] {
  let efectivo = modelo
  if (efectivo === null) {
    efectivo = id === 'codex' ? lista.predeterminadoCli ?? null : separar(id, predeterminado ?? null).modelo
  }
  if (efectivo === null) return []
  return lista.razonamientos?.[efectivo] ?? []
}
