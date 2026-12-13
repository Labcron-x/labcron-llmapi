import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, CircleCheck, CircleX } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'

type Agotado = { agente: string; hasta: number }
type Agotados = { agotados: Agotado[] }
type Fila = { estado: 'ok' | 'aviso' | 'falla'; nombre: string; detalle: string; arreglable: boolean }
type Revision = { disponible: boolean; filas: Fila[]; error?: string }
const rutaAgotados = '/api/labcron/orquestador-agotados'
const rutaRevision = '/api/labcron/orquestador-revision'
const claveAgotados = ['labcron', 'orquestador-agotados']
const claveRevision = ['labcron', 'orquestador-revision']
const NOMBRES = new Map([['labcron', 'Labcron LLM Router']])
// Sin vidrio: estas secciones cambian de alto al cargar y Chrome dejaba un rectángulo oscuro con backdrop-filter.
const ICONOS = { ok: CircleCheck, aviso: CircleAlert, falla: CircleX }
const COLORES = { ok: 'text-emerald-600', aviso: 'text-amber-600', falla: 'text-destructive' }

export function AgentesSinCuota() {
  const { t, locale } = useI18n()
  const queryClient = useQueryClient()
  const consulta = useQuery({
    queryKey: claveAgotados,
    queryFn: ({ signal }) => apiFetch<Agotados>(rutaAgotados, { signal }),
    refetchInterval: 60_000,
  })
  const quitar = useMutation({
    mutationFn: (agente: string) => apiFetch<Agotados>(`${rutaAgotados}/${encodeURIComponent(agente)}`, { method: 'DELETE' }),
    onSuccess: datos => queryClient.setQueryData(claveAgotados, datos),
  })
  const agotados = consulta.data?.agotados ?? []
  // Hora de la última lectura (se refresca cada minuto): la cuenta regresiva avanza sin leer el reloj al renderizar.
  const ahora = consulta.dataUpdatedAt
  const vuelve = (hasta: number) => {
    const total = Math.max(1, Math.ceil((hasta - ahora) / 60_000))
    const time = new Date(hasta).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    return total >= 60
      ? t('orquestador.quotaBackHours', { hours: String(Math.floor(total / 60)), minutes: String(total % 60), time })
      : t('orquestador.quotaBackMinutes', { minutes: String(total), time })
  }

  return (
    <section aria-labelledby="orquestador-sin-cuota" className="space-y-4 rounded-3xl border bg-card p-4 sm:p-6 backdrop-filter-none!">
      <div>
        <h2 id="orquestador-sin-cuota" className="text-lg font-semibold">{t('orquestador.quotaTitle')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t('orquestador.quotaHelp')}</p>
      </div>
      {consulta.isError ? (
        <p role="status" className="text-sm text-destructive">{t('orquestador.quotaLoadError')}</p>
      ) : agotados.length === 0 ? (
        <p role="status" className="text-sm text-muted-foreground">{consulta.isPending ? '…' : t('orquestador.quotaNone')}</p>
      ) : (
        <ul className="divide-y rounded-2xl border">
          {agotados.map(a => (
            <li key={a.agente} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <p className="font-medium">{NOMBRES.get(a.agente) ?? a.agente}</p>
                <p className="text-sm text-muted-foreground">{vuelve(a.hasta)}</p>
              </div>
              <Button type="button" variant="outline" size="sm" disabled={quitar.isPending}
                aria-label={`${t('orquestador.quotaClear')} ${NOMBRES.get(a.agente) ?? a.agente}`}
                onClick={() => quitar.mutate(a.agente)}>
                {t('orquestador.quotaClear')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {quitar.isError && <p role="alert" className="text-sm text-destructive">{t('orquestador.quotaClearError')}</p>}
    </section>
  )
}

export function RevisionSistema() {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const consulta = useQuery({
    queryKey: claveRevision,
    queryFn: ({ signal }) => apiFetch<Revision>(rutaRevision, { signal }),
    staleTime: 60_000,
  })
  const arreglar = useMutation({
    mutationFn: () => apiFetch<Revision>(`${rutaRevision}/arreglar`, { method: 'POST' }),
    onSuccess: datos => {
      queryClient.setQueryData(claveRevision, datos)
      void queryClient.invalidateQueries({ queryKey: claveAgotados })
    },
  })
  const datos = consulta.data
  const filas = datos?.filas ?? []
  const fallas = filas.filter(f => f.estado === 'falla').length
  const ocupado = consulta.isFetching || arreglar.isPending

  return (
    <section aria-labelledby="orquestador-revision" className="space-y-4 rounded-3xl border bg-card p-4 sm:p-6 backdrop-filter-none!">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="orquestador-revision" className="text-lg font-semibold">{t('orquestador.checkTitle')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('orquestador.checkHelp')}</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" disabled={ocupado} onClick={() => void consulta.refetch()}>
            {t('orquestador.checkAgain')}
          </Button>
          <Button type="button" size="sm" disabled={ocupado || !filas.some(f => f.arreglable)} onClick={() => arreglar.mutate()}>
            {t('orquestador.checkFix')}
          </Button>
        </div>
      </div>
      {consulta.isError || arreglar.isError ? (
        <p role="status" className="text-sm text-destructive">{t('orquestador.checkLoadError')}</p>
      ) : ocupado && !filas.length ? (
        <p role="status" className="text-sm text-muted-foreground">{t('orquestador.checkRunning')}</p>
      ) : datos && !datos.disponible ? (
        <p role="status" className="text-sm text-muted-foreground">{t(datos.error ? 'orquestador.checkLoadError' : 'orquestador.checkUnavailable')}</p>
      ) : filas.length ? (
        <>
          <ul className="divide-y rounded-2xl border">
            {filas.map((f, i) => {
              const Icono = ICONOS[f.estado]
              return (
                <li key={`${f.nombre}-${i}`} className="flex items-start gap-3 p-3">
                  <Icono aria-hidden className={cn('mt-0.5 size-4 shrink-0', COLORES[f.estado])} />
                  <div className="min-w-0">
                    <p className="font-medium">{f.nombre}</p>
                    <p className="break-words text-sm text-muted-foreground">
                      {f.detalle}
                      {f.arreglable && <span className="ml-2 text-xs text-primary">{t('orquestador.checkFixable')}</span>}
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
          <p role="status" className={cn('text-sm', fallas ? 'text-destructive' : 'text-muted-foreground')}>
            {ocupado ? t('orquestador.checkRunning') : fallas ? t('orquestador.checkFailures', { count: String(fallas) }) : t('orquestador.checkAllGood')}
          </p>
        </>
      ) : null}
    </section>
  )
}