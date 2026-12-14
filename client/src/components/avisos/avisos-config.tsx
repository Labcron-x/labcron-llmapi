import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import { CLAVE_AVISOS_NAVEGADOR } from './avisos-navegador'

type EstadoTelegram = { configurado: boolean; vinculado: boolean; bot: string | null; codigo: { valor: string; expira: number } | null }
const ruta = '/api/labcron/avisos/telegram'

export function AvisosConfig() {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [token, setToken] = useState('')
  const [navegador, setNavegador] = useState(() => { try { return localStorage.getItem(CLAVE_AVISOS_NAVEGADOR) === '1' } catch { return false } })
  const [permiso, setPermiso] = useState(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission))
  const estado = useQuery({
    queryKey: ['avisos', 'telegram'],
    queryFn: () => apiFetch<EstadoTelegram>(ruta),
    retry: false,
    refetchInterval: q => (q.state.data?.codigo && !q.state.data.vinculado ? 3000 : false),
  })
  const poner = (datos: EstadoTelegram) => queryClient.setQueryData(['avisos', 'telegram'], datos)
  const guardar = useMutation({
    mutationFn: () => apiFetch<EstadoTelegram>(ruta, { method: 'PUT', body: JSON.stringify({ token: token.trim() }) }),
    onSuccess: d => { setToken(''); poner(d) },
    onError: e => toast.error((e as Error).message),
  })
  const codigo = useMutation({ mutationFn: () => apiFetch<EstadoTelegram>(`${ruta}/codigo`, { method: 'POST' }), onSuccess: poner })
  const olvidar = useMutation({ mutationFn: () => apiFetch<EstadoTelegram>(ruta, { method: 'DELETE' }), onSuccess: poner })
  const probar = useMutation({
    mutationFn: () => apiFetch('/api/labcron/avisos/probar', { method: 'POST' }),
    onSuccess: () => toast.success(t('alerts.testSent')),
  })

  const cambiarNavegador = async (activar: boolean) => {
    if (activar && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      setPermiso(await Notification.requestPermission())
    }
    setNavegador(activar)
    try { localStorage.setItem(CLAVE_AVISOS_NAVEGADOR, activar ? '1' : '0') } catch { /* sin almacenamiento */ }
  }

  if (estado.isError) return null
  const e = estado.data
  return (
    <section aria-labelledby="orquestador-avisos" className="space-y-4 rounded-3xl border bg-card p-4 sm:p-6 backdrop-filter-none!">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="orquestador-avisos" className="text-lg font-semibold">{t('alerts.title')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('alerts.help')}</p>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={probar.isPending} onClick={() => probar.mutate()}>{t('alerts.test')}</Button>
      </div>

      <div className="space-y-1">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={navegador} onChange={ev => void cambiarNavegador(ev.target.checked)} />
          {t('alerts.browser')}
        </label>
        <p className="text-xs text-muted-foreground">
          {permiso === 'denied' ? t('alerts.browserDenied') : permiso === 'unsupported' ? t('alerts.browserUnsupported') : t('alerts.browserHelp')}
        </p>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Telegram</p>
        {!e?.configurado && (
          <>
            <p className="text-xs text-muted-foreground">{t('alerts.telegramStep1')}</p>
            <div className="flex flex-wrap gap-2">
              <Input className="max-w-md" type="password" autoComplete="off" placeholder="123456789:AA…" aria-label={t('alerts.token')} value={token} onChange={ev => setToken(ev.target.value)} />
              <Button type="button" size="sm" disabled={!token.trim() || guardar.isPending} onClick={() => guardar.mutate()}>{t('alerts.save')}</Button>
            </div>
          </>
        )}
        {e?.configurado && !e.vinculado && (
          <div className="space-y-2 text-sm">
            <p>{t('alerts.botSaved', { bot: e.bot ? `@${e.bot}` : '' })}</p>
            {e.codigo ? (
              <p>
                {t('alerts.sendCode')} <code className="rounded bg-muted px-1.5 py-0.5 font-mono">/vincular {e.codigo.valor}</code>
                {e.bot && <> · <a className="underline" href={`https://t.me/${e.bot}?start=${e.codigo.valor}`} target="_blank" rel="noreferrer">{t('alerts.openTelegram')}</a></>}
              </p>
            ) : (
              <Button type="button" size="sm" onClick={() => codigo.mutate()}>{t('alerts.link')}</Button>
            )}
          </div>
        )}
        {e?.vinculado && <p className="text-sm">{t('alerts.linked', { bot: e.bot ? `@${e.bot}` : '' })}</p>}
        {e?.configurado && (
          <Button type="button" variant="ghost" size="sm" onClick={() => olvidar.mutate()}>{t('alerts.forget')}</Button>
        )}
      </div>
    </section>
  )
}
