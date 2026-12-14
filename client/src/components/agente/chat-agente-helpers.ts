export function queHace(pasos: { id: string; nombre: string; detalle: string; salida?: string; error?: boolean; origen?: 'panel' | 'telegram' | 'regla' }[]): { agente: string; tarea: string } | { paso: string } | null {
  const p = [...pasos].reverse().find(x => x.nombre !== 'permiso' && x.salida === undefined)
  if (!p) return null
  const lanzado = p.detalle.match(/(?:lanzar|fondo)\.sh\s+(?:lanzar\s+)?(\S+)\s+(T\d+)/)
  if (lanzado) return { agente: lanzado[1], tarea: lanzado[2] }
  const texto = `${p.nombre}: ${p.detalle}`
  return { paso: texto.length > 90 ? `${texto.slice(0, 90)}…` : texto }
}

export const tokensCortos = (n: number, locale: string) =>
  new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n)