import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Check, Copy, Search } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { copyText } from '@/lib/clipboard'
import { toast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageHeader } from '@/components/page-header'
import { SECCIONES_AYUDA, type ComandoAyuda, type SeccionAyudaId } from '@/data/ayuda-comandos'

interface SkillItem {
  tipo: 'skill' | 'agente' | 'comando'
  nombre: string
  descripcion: string
  descripcionEs?: string
  activa: boolean
  uso?: string
}

interface SkillsResponse {
  items: SkillItem[]
}

type FiltroSeccion = 'todas' | SeccionAyudaId

const FILTROS: { id: FiltroSeccion; etiqueta: string }[] = [
  { id: 'todas', etiqueta: 'Todas' },
  { id: 'orquestador', etiqueta: 'Orquestador' },
  { id: 'labcron', etiqueta: 'Labcron LLM' },
  { id: 'claude', etiqueta: 'Claude Code básico' },
  { id: 'skills', etiqueta: 'Skills y comandos Lab' },
]

function coincide(comando: ComandoAyuda, busqueda: string): boolean {
  if (!busqueda) return true
  return [comando.comando, comando.que_hace, comando.cuando_usarlo, comando.ejemplo]
    .some((valor) => valor.toLowerCase().includes(busqueda))
}

export default function AyudaPage() {
  const [q, setQ] = useState('')
  const [seccion, setSeccion] = useState<FiltroSeccion>('todas')
  const [copiado, setCopiado] = useState<string | null>(null)

  const { data } = useQuery<SkillsResponse>({
    queryKey: ['skills'],
    queryFn: () => apiFetch('/api/skills'),
  })

  const comandosLab = useMemo<ComandoAyuda[]>(() => (data?.items ?? [])
    .filter((item) => item.tipo === 'comando' && item.activa)
    .map((item) => {
      const uso = item.uso ?? `/${item.nombre}`
      return {
        comando: uso,
        que_hace: item.descripcionEs || item.descripcion || 'Sin descripción',
        ejemplo: uso,
        cuando_usarlo: 'Cuando quieras usar este comando en Claude Code; se activa desde la página Skills.',
      }
    }), [data?.items])

  const secciones = useMemo(() => SECCIONES_AYUDA.map((s) => (
    s.id === 'skills' ? { ...s, comandos: comandosLab } : s
  )), [comandosLab])

  const conteos = useMemo(() => {
    const porSeccion = Object.fromEntries(secciones.map((s) => [s.id, s.comandos.length])) as Record<SeccionAyudaId, number>
    return {
      todas: secciones.reduce((total, s) => total + s.comandos.length, 0),
      ...porSeccion,
    } satisfies Record<FiltroSeccion, number>
  }, [secciones])

  const busqueda = q.trim().toLowerCase()
  const visibles = useMemo(() => secciones
    .filter((s) => seccion === 'todas' || seccion === s.id)
    .map((s) => ({ ...s, comandos: s.comandos.filter((c) => coincide(c, busqueda)) }))
    .filter((s) => s.comandos.length > 0 || (s.id === 'skills' && !busqueda && comandosLab.length === 0)),
  [secciones, seccion, busqueda, comandosLab.length])

  const totalVisibles = visibles.reduce((total, s) => total + s.comandos.length, 0)
  const muestraEnlaceSkills = visibles.some((s) => s.id === 'skills' && s.comandos.length === 0)

  async function copiar(comando: string) {
    const ok = await copyText(comando)
    if (!ok) {
      toast.error('No se pudo copiar el comando')
      return
    }
    setCopiado(comando)
    toast.success('Comando copiado')
    window.setTimeout(() => setCopiado((actual) => actual === comando ? null : actual), 1500)
  }

  return (
    <div>
      <PageHeader
        title="Manual de uso"
        description="Comandos reales para trabajar con Claude Code, el orquestador y Labcron LLM."
      />

      <div className="space-y-6">
        <section className="rounded-xl border p-4">
          <h2 className="text-lg font-semibold">Cómo empezar</h2>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>Instala Labcron LLM con <code className="font-mono text-xs">bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh instalar</code>.</li>
            <li>Actívalo con tu clave en el panel: <code className="font-mono text-xs">panel</code> y luego <code className="font-mono text-xs">clave &lt;clave&gt;</code>.</li>
            <li>Pide tareas a Claude con <code className="font-mono text-xs">/orquestar-agentes &lt;tarea&gt;</code>.</li>
          </ol>
        </section>

        <div className="relative max-w-xl">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar comandos"
            aria-label="Buscar comandos"
            className="pl-8"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          {FILTROS.map((filtro) => (
            <Button
              key={filtro.id}
              variant={seccion === filtro.id ? 'default' : 'outline'}
              size="sm"
              onClick={() => setSeccion(filtro.id)}
            >
              {`${filtro.etiqueta} (${conteos[filtro.id]})`}
            </Button>
          ))}
        </div>

        {totalVisibles === 0 && !muestraEnlaceSkills ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">No hay comandos que coincidan con la búsqueda.</p>
        ) : (
          <div className="space-y-8">
            {visibles.map((s) => (
              <section key={s.id} className="space-y-3">
                <div>
                  <h2 className="text-lg font-semibold">{s.titulo}</h2>
                  {s.descripcion && <p className="mt-1 max-w-[80ch] text-sm text-muted-foreground">{s.descripcion}</p>}
                </div>
                {s.comandos.length === 0 ? (
                  <div className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
                    <Link to="/skills" className="font-medium text-primary underline-offset-4 hover:underline">Ir a Skills</Link>
                  </div>
                ) : (
                  <div className="grid gap-3 lg:grid-cols-2">
                    {s.comandos.map((comando) => (
                      <article key={`${s.id}:${comando.comando}`} className="rounded-xl border p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <code className="min-w-0 break-all font-mono text-xs text-foreground">{comando.comando}</code>
                          <Button size="sm" variant="outline" onClick={() => void copiar(comando.comando)}>
                            {copiado === comando.comando ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                            Copiar
                          </Button>
                        </div>
                        <div className="mt-3 space-y-2 text-sm">
                          <p>
                            <span className="font-semibold">Qué hace: </span>
                            <span className="text-muted-foreground">{comando.que_hace}</span>
                          </p>
                          <p>
                            <span className="font-semibold">Cuándo usarlo: </span>
                            <span className="text-muted-foreground">{comando.cuando_usarlo}</span>
                          </p>
                        </div>
                        <pre className="mt-3 overflow-x-auto rounded-lg bg-muted/50 p-2 text-xs">
                          <code className="font-mono">{comando.ejemplo}</code>
                        </pre>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
