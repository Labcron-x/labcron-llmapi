// Labcron: al abrir /inicio revisa si hay versiones nuevas del router, de las skills y de los CLI, y deja elegir
// entre actualizar o no. "Ahora no" guarda lo ofrecido y no vuelve a preguntar hasta que haya algo más nuevo.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2, RefreshCw, X } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useServerUpdate } from '@/lib/docker-update'
import { fetchLatestIndex, isNewBuild, loadedEntryScript } from '@/lib/new-build'
import { useI18n } from '@/i18n'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogPopup, DialogTitle } from '@/components/ui/dialog'

type Item = { id: string; actual: string | null; nueva: string | null; hay: boolean; detalle?: string }
type Actualizaciones = { items: Item[]; aplicar: boolean }
type CheckRouter = { status: string; localSha: string | null; remoteSha?: string; version?: string | null }
type Fase = 'idle' | 'abriendo' | 'esperando' | 'fallo' | 'tope' | 'manual'
type Cambio = { hash: string; titulo: string }
type Plan = { id: string; total: number; cambios: Cambio[]; recompila: boolean; dependencias: boolean; migraciones: boolean }
type Recibo = {
  inicio: string | null
  fin: string | null
  resultado: 'en_curso' | 'correcta' | 'revertida' | 'fallida' | 'interrumpida'
  etapa: string | null
  motivo: string | null
}
const ETAPAS = ['descargar', 'detener', 'respaldar', 'compilar', 'arrancar']
const COLOR_RECIBO: Record<Recibo['resultado'], string> = {
  en_curso: 'text-muted-foreground',
  correcta: 'text-muted-foreground',
  revertida: 'text-amber-600',
  fallida: 'text-destructive',
  interrumpida: 'text-destructive',
}

export const DESCARTADAS = 'labcron.inicio.actualizacionesDescartadas'
const ESPERA_MS = 10 * 60 * 1000
const CADA_MS = 3000
const COMANDOS: Record<string, string> = {
  router: 'bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh actualizar',
  'skill-orquestador': 'git -C ~/.claude/skills/orquestar-agentes pull --ff-only',
  'skill-codex': 'git -C ~/.codex/skills/orquestar-codex pull --ff-only',
  codex: 'npm i -g @openai/codex@latest',
  claude: 'claude update',
  opencode: 'npm i -g opencode-ai@latest',
  gemini: 'npm i -g @google/gemini-cli@latest',
}

const clave = (id: string) => id.replace(/-(\w)/g, (_, letra: string) => letra.toUpperCase())
const corto = (valor?: string | null) => (valor && /^[0-9a-f]{40}$/.test(valor) ? valor.slice(0, 7) : valor) ?? '?'

function leerDescartadas(): string | null {
  try { return localStorage.getItem(DESCARTADAS) } catch { return null }
}

// Espera a que el router se reinicie (cae y vuelve, o sirve otra compilación) y recarga la página.
async function esperarRouter(): Promise<boolean> {
  const cargado = loadedEntryScript()
  const tope = Date.now() + ESPERA_MS
  let cayo = false
  while (Date.now() < tope) {
    await new Promise(resolve => setTimeout(resolve, CADA_MS))
    try {
      const html = await fetchLatestIndex()
      if (cayo || isNewBuild(cargado, html)) {
        window.location.reload()
        return true
      }
    } catch {
      cayo = true
    }
  }
  return false
}

export function InicioActualizaciones() {
  const { t, locale } = useI18n()
  const [forzar, setForzar] = useState(0)
  const [abierto, setAbierto] = useState<boolean | null>(null)
  const [fase, setFase] = useState<Fase>('idle')
  const servidor = useServerUpdate(ESPERA_MS)
  const propias = useQuery({
    queryKey: ['labcron', 'actualizaciones', forzar],
    queryFn: () => apiFetch<Actualizaciones>(`/api/labcron/actualizaciones${forzar ? '?forzar=1' : ''}`),
    staleTime: Infinity,
  })
  const router = useQuery({
    queryKey: ['labcron', 'inicio', 'update-check', forzar],
    queryFn: () => apiFetch<CheckRouter>('/api/update/check'),
    staleTime: Infinity,
  })

  const pendientes: Item[] = (propias.data?.items ?? []).filter(item => item.hay)
  if (router.data?.status === 'available') {
    pendientes.unshift({ id: 'router', actual: router.data.localSha, nueva: router.data.remoteSha ?? null, hay: true })
  }
  const firma = pendientes.map(item => `${item.id}@${item.nueva}`).sort().join('|')
  const buscando = propias.isFetching || router.isFetching
  // Al día se muestra la versión instalada del router (p. ej. v0.17.13) en vez de «todo al día».
  const version = router.data?.version ? `v${router.data.version.replace(/^v/, '')}` : null
  const mostrar = pendientes.length > 0 && (abierto ?? firma !== leerDescartadas())
  const planes = useQuery({
    queryKey: ['labcron', 'actualizaciones', 'plan', forzar],
    queryFn: () => apiFetch<{ planes: Plan[] }>('/api/labcron/actualizaciones/plan'),
    enabled: mostrar,
    staleTime: Infinity,
  })
  const recibos = useQuery({
    queryKey: ['labcron', 'actualizaciones', 'recibos', forzar],
    queryFn: () => apiFetch<{ recibos: Recibo[] }>('/api/labcron/actualizaciones/recibos'),
    staleTime: 60_000,
  })
  const plan = (id: string) => planes.data?.planes.find(p => p.id === id)
  const planRouter = plan('router')
  const ultimo = recibos.data?.recibos[0]
  const textoUltimo = (r: Recibo) => {
    const cuando = r.fin ?? r.inicio
    const fecha = cuando ? new Date(cuando).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) : ''
    const etapa = r.etapa && ETAPAS.includes(r.etapa) ? t(`inicio.updates.stage.${r.etapa}`) : ''
    const motivo = r.resultado === 'fallida' && r.motivo ? ` — ${r.motivo}` : ''
    return t(`inicio.updates.last.${r.resultado}`, { etapa, fecha }) + motivo
  }

  function ahoraNo() {
    try { localStorage.setItem(DESCARTADAS, firma) } catch { /* Sin almacenamiento: solo se cierra. */ }
    setAbierto(false)
  }

  async function actualizar() {
    if (propias.data?.aplicar) {
      setFase('abriendo')
      try {
        await apiFetch('/api/labcron/actualizaciones/aplicar', { method: 'POST' })
      } catch {
        setFase('fallo')
        return
      }
      setFase('esperando')
      if (!await esperarRouter()) setFase('tope')
      return
    }
    if (pendientes.every(item => item.id === 'router')) {
      setFase('esperando')
      await servidor.start()
      return
    }
    setFase('manual')
  }

  const faseServidor = servidor.phase === 'failed' ? 'fallo' : servidor.phase === 'timeout' ? 'tope' : fase
  return (
    <section aria-labelledby="inicio-actualizaciones" className="flex flex-col items-start gap-1">
      <p id="inicio-actualizaciones" className="text-sm">
        <span className="font-semibold">{t('inicio.updates.title')}: </span>
        {buscando ? t('inicio.updates.checking')
          : pendientes.length
            ? `${version ? `${version} · ` : ''}${t('inicio.updates.available', { count: pendientes.length })}`
            : version ?? t('inicio.updates.upToDate')}
      </p>
      {ultimo && ultimo.resultado !== 'en_curso' && (
        <p className={cn('text-xs', COLOR_RECIBO[ultimo.resultado])}>{textoUltimo(ultimo)}</p>
      )}
      <div className="flex gap-2">
        {pendientes.length > 0 && !mostrar && (
          <Button size="sm" variant="outline" onClick={() => setAbierto(true)}>{t('inicio.updates.see')}</Button>
        )}
        <Button size="sm" variant="secondary" className="rounded-full" disabled={buscando} onClick={() => { setForzar(n => n + 1); setAbierto(true); setFase('idle') }}>
          <RefreshCw className={buscando ? 'size-3.5 animate-spin' : 'size-3.5'} />
          {t('inicio.updates.check')}
        </Button>
      </div>

      <Dialog open={mostrar} onOpenChange={abrir => { if (!abrir) ahoraNo() }}>
        <DialogPopup maxWidth="max-w-md" className="space-y-4 p-5">
          <div className="flex items-start justify-between gap-4">
            <DialogTitle>{t('inicio.updates.dialogTitle')}</DialogTitle>
            <DialogClose aria-label={t('inicio.updates.later')} className="-me-1 rounded-lg p-1 text-muted-foreground hover:text-foreground">
              <X className="size-4" />
            </DialogClose>
          </div>
          <ul className="space-y-1.5 text-sm">
            {pendientes.map(item => (
              <li key={item.id} className="space-y-1">
                <div className="flex justify-between gap-3">
                  <span className="font-medium">{t(`inicio.updates.names.${clave(item.id)}`)}</span>
                  <span className="font-mono text-xs text-muted-foreground">{corto(item.actual)} → {corto(item.nueva)}</span>
                </div>
                {plan(item.id) && (
                  <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer">{t('inicio.updates.changes', { count: plan(item.id)!.total })}</summary>
                    <ul className="mt-1 space-y-0.5 ps-4">
                      {plan(item.id)!.cambios.map(c => (
                        <li key={c.hash}><span className="font-mono">{c.hash}</span> {c.titulo}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            ))}
          </ul>
          {planRouter && (planRouter.recompila || planRouter.dependencias || planRouter.migraciones) && (
            <ul className="space-y-1 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
              {planRouter.recompila && <li>{t('inicio.updates.planRestart')}</li>}
              {planRouter.dependencias && <li>{t('inicio.updates.planDependencies')}</li>}
              {planRouter.migraciones && <li>{t('inicio.updates.planDatabase')}</li>}
              <li>{t('inicio.updates.planSafe')}</li>
            </ul>
          )}
          {faseServidor === 'esperando' && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              {propias.data?.aplicar ? t('inicio.updates.windowOpened') : t('inicio.updates.waiting')}
            </p>
          )}
          {faseServidor === 'fallo' && <p role="alert" className="text-sm text-destructive">{t('inicio.updates.failed')}</p>}
          {faseServidor === 'tope' && <p role="status" className="text-sm text-muted-foreground">{t('inicio.updates.timeout')}</p>}
          {faseServidor === 'manual' && (
            <div className="space-y-2 text-sm">
              <p className="text-muted-foreground">{t('inicio.updates.manual')}</p>
              <pre className="overflow-x-auto rounded-lg bg-muted px-3 py-2 font-mono text-xs">
                {pendientes.map(item => COMANDOS[item.id]).filter(Boolean).join('\n')}
              </pre>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={ahoraNo}>{t('inicio.updates.later')}</Button>
            <Button onClick={() => void actualizar()} disabled={faseServidor === 'abriendo' || faseServidor === 'esperando'}>
              {faseServidor === 'abriendo' && <Loader2 className="size-4 animate-spin" />}
              {t('inicio.updates.update')}
            </Button>
          </div>
        </DialogPopup>
      </Dialog>
    </section>
  )
}
