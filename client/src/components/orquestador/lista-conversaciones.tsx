import { useState } from 'react'
import { useIsMutating, useMutation, useQuery } from '@tanstack/react-query'
import { Check, Copy, Loader2, Play } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { copyText } from '@/lib/clipboard'
import { toast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { PERFIL_ORQUESTADOR } from '@/components/orquestador/perfil-orquestador'

type Proveedor = 'claude' | 'codex'
type Comandos = { bash?: string; powershell?: string; orquestador: string }
type Sesion = { sessionId: string; cwd: string; updatedAt: string; title: string; mensajes: number; ultimo?: string; comandos: Comandos }
type SesionProveedor = Sesion & { proveedor: Proveedor }
export type RespuestaSesiones = { sessions?: Sesion[]; puedeAbrir?: boolean; perfilLabcron?: boolean }
export type Perfil = { id: number; name: string; is_active?: boolean | number }

function hace(iso: string): string {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (min < 1) return 'ahora'
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `hace ${h} h`
  return `hace ${Math.round(h / 24)} d`
}

export function CopiarBoton({ texto, etiqueta }: { texto: string; etiqueta: string }) {
  const [ok, setOk] = useState(false)
  return (
    <Button size="sm" variant="outline" onClick={() => void copyText(texto).then(r => {
      if (!r) { toast.error('No se pudo copiar'); return }
      setOk(true); toast.success(`${etiqueta} copiado`); setTimeout(() => setOk(false), 1500)
    })}>
      {ok ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {etiqueta}
    </Button>
  )
}

export function ListaConversaciones() {
  const [filtro, setFiltro] = useState<'todas' | 'claude' | 'codex'>('todas')
  const guardandoPerfil = useIsMutating({ mutationKey: PERFIL_ORQUESTADOR }) > 0
  const claude = useQuery<RespuestaSesiones>({
    queryKey: ['labcron', 'claude-sessions'],
    queryFn: () => apiFetch('/api/labcron/claude-sessions'),
  })
  const codex = useQuery<RespuestaSesiones>({
    queryKey: ['labcron', 'codex-sessions'],
    queryFn: () => apiFetch('/api/labcron/codex-sessions'),
  })
  const { data: perfiles } = useQuery<Perfil[]>({ queryKey: ['profiles'], queryFn: () => apiFetch('/api/profiles') })
  const hayCadenaCodex = (Array.isArray(perfiles) ? perfiles : []).some(p => p.name === 'codex-primero')

  const abrir = useMutation({
    mutationFn: ({ s, usarRouter }: { s: SesionProveedor; usarRouter: boolean }) => apiFetch<{ cwd: string }>(
      s.proveedor === 'codex' ? '/api/labcron/codex-continue' : '/api/labcron/claude-continue',
      { method: 'POST', body: JSON.stringify({
        sessionId: s.sessionId,
        usarRouter,
        ...(s.proveedor === 'codex' && hayCadenaCodex ? { cadena: true } : {}),
      }) },
    ),
    onSuccess: (r, variables) => toast.success(`Se abrió una terminal en ${r.cwd} (${variables.usarRouter ? 'con Labcron' : 'con tu cuenta'})`),
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const sesiones: SesionProveedor[] = [
    ...(claude.data?.sessions ?? []).map(s => ({ ...s, proveedor: 'claude' as const })),
    ...(codex.data?.sessions ?? []).map(s => ({ ...s, proveedor: 'codex' as const })),
  ].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
  const conteos = {
    todas: sesiones.length,
    claude: sesiones.filter(s => s.proveedor === 'claude').length,
    codex: sesiones.filter(s => s.proveedor === 'codex').length,
  }
  const visibles = filtro === 'todas' ? sesiones : sesiones.filter(s => s.proveedor === filtro)
  const cargando = claude.isLoading || codex.isLoading

  return (
    <section aria-labelledby="inicio-conversaciones" className="flex flex-col rounded-3xl border bg-card p-6 lg:col-span-2">
      <h2 id="inicio-conversaciones" className="text-lg font-semibold">Tus conversaciones</h2>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          key="todas"
          variant="outline"
          size="sm"
          className={filtro === 'todas' ? 'border-emerald-500 text-emerald-400 hover:text-emerald-300 dark:border-emerald-500' : undefined}
          aria-pressed={filtro === 'todas'}
          onClick={() => setFiltro('todas')}
        >
          {`Todas (${conteos.todas})`}
        </Button>
        <Button
          key="claude"
          variant="outline"
          size="sm"
          className={filtro === 'claude' ? 'border-emerald-500 text-emerald-400 hover:text-emerald-300 dark:border-emerald-500' : undefined}
          aria-pressed={filtro === 'claude'}
          onClick={() => setFiltro('claude')}
        >
          {`Claude (${conteos.claude})`}
        </Button>
        <Button
          key="codex"
          variant="outline"
          size="sm"
          className={filtro === 'codex' ? 'border-emerald-500 text-emerald-400 hover:text-emerald-300 dark:border-emerald-500' : undefined}
          aria-pressed={filtro === 'codex'}
          onClick={() => setFiltro('codex')}
        >
          {`Codex (${conteos.codex})`}
        </Button>
      </div>

      <div className="relative mt-4 min-h-60 flex-1">
        <div className="max-h-96 space-y-2 overflow-y-auto pr-1 lg:absolute lg:inset-0 lg:max-h-none">
        {cargando && <div className="text-sm text-muted-foreground"><Loader2 className="mr-1 inline size-4 animate-spin" /> Buscando tus conversaciones…</div>}
        {!cargando && !sesiones.length && (
          <div className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
            No encontré conversaciones de Claude Code ni de Codex en esta computadora.
          </div>
        )}
        {visibles.map(s => (
          <div key={`${s.proveedor}-${s.sessionId}`} className="rounded-2xl border bg-background/40 px-4 py-3">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-3">
                  <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium">{s.proveedor === 'claude' ? 'Claude' : 'Codex'}</span>
                  <div className="line-clamp-2 text-[15px] font-semibold leading-snug" title={s.title}>{s.title}</div>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {(s.proveedor === 'claude' ? claude.data?.puedeAbrir : codex.data?.puedeAbrir) ? (
                  <>
                    <Button size="sm" className="h-8 rounded-full bg-gradient-to-b from-orange-500 to-orange-600 px-3.5 text-[13px] font-semibold text-white shadow-md shadow-orange-500/25 hover:from-orange-400 hover:to-orange-500" disabled={abrir.isPending || guardandoPerfil} onClick={() => abrir.mutate({ s, usarRouter: false })}>
                      {abrir.isPending && abrir.variables?.s.sessionId === s.sessionId && abrir.variables?.s.proveedor === s.proveedor && !abrir.variables?.usarRouter
                        ? <Loader2 className="size-3.5 animate-spin" />
                        : <Play className="size-3.5" />}
                      Seguir con mi cuenta
                    </Button>
                    <Button size="sm" variant="outline" className="h-8 rounded-full bg-background/60 px-3.5 text-[13px] font-semibold" disabled={abrir.isPending || guardandoPerfil} onClick={() => abrir.mutate({ s, usarRouter: true })}>
                      {abrir.isPending && abrir.variables?.s.sessionId === s.sessionId && abrir.variables?.s.proveedor === s.proveedor && abrir.variables?.usarRouter
                        ? <Loader2 className="size-3.5 animate-spin" />
                        : <Play className="size-3.5" />}
                      {s.proveedor === 'claude' ? 'Claude' : 'Codex'} gratis (Labcron)
                    </Button>
                  </>
                ) : (
                  <CopiarBoton texto={s.comandos.orquestador} etiqueta="Comando" />
                )}
              </div>
            </div>
            <div className="mt-1.5 truncate font-mono text-[11px] text-muted-foreground" title={s.cwd}>
              {s.cwd} · {s.mensajes} mensaje{s.mensajes === 1 ? '' : 's'} · {hace(s.updatedAt)}
            </div>
          </div>
        ))}
      </div>
      </div>
    </section>
  )
}
