import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'

type Entrada = {
  fecha: string; conversacion: string; titulo: string; cwd: string; motor: string; modelo?: string
  tipo: 'turno-inicio' | 'turno-fin' | 'herramienta' | 'permiso'; detalle: string; aprobado?: boolean; origen?: 'panel' | 'telegram' | 'regla'; ok?: boolean
}

// Qué hizo el chat agente, cuándo y con qué cuenta. Por defecto solo el proyecto abierto.
export function PanelRegistro({ cwd, abrir }: { cwd: string; abrir: (conversacion: string) => void }) {
  const { t, locale } = useI18n()
  const [soloProyecto, setSoloProyecto] = useState(true)
  const filtro = soloProyecto && cwd ? `&cwd=${encodeURIComponent(cwd)}` : ''
  const registro = useQuery({
    queryKey: ['agente', 'registro', filtro],
    queryFn: () => apiFetch<{ registro: Entrada[] }>(`/api/labcron/agente/registro?limite=200${filtro}`),
    refetchInterval: 5000,
  })
  const hora = (f: string) => new Date(f).toLocaleString(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const etiqueta = (e: Entrada) => {
    if (e.tipo === 'permiso') return `${e.aprobado ? '✅' : '❌'} ${t('agent.log.permission')}${e.origen ? ` (${t(`agent.origin.${e.origen}`)})` : ''}`
    if (e.tipo === 'turno-fin') return `${e.ok ? '🏁' : '⚠️'} ${t('agent.log.turnEnd')}`
    return e.tipo === 'turno-inicio' ? `▶️ ${t('agent.log.turnStart')}` : `🔧 ${t('agent.log.tool')}`
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs">
      <label className="flex items-center gap-2 border-b border-border/60 px-3 py-2">
        <input type="checkbox" checked={soloProyecto} onChange={e => setSoloProyecto(e.target.checked)} />{t('agent.log.onlyProject')}
      </label>
      <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3">
        {!registro.data?.registro.length && <li className="text-muted-foreground">{t('agent.log.empty')}</li>}
        {registro.data?.registro.map((e, i) => (
          <li key={`${e.fecha}-${i}`} className={cn('space-y-0.5 rounded-md border border-border/60 p-2', e.tipo === 'permiso' && !e.aprobado && 'border-destructive/50')}>
            <div className="flex items-center gap-1.5">
              <span className="font-medium">{etiqueta(e)}</span>
              <span className="ms-auto text-muted-foreground">{hora(e.fecha)}</span>
            </div>
            <button className="block max-w-full truncate text-left text-muted-foreground underline-offset-2 hover:underline" onClick={() => abrir(e.conversacion)} title={e.cwd}>
              {e.titulo} · {e.motor}{e.modelo ? ` · ${e.modelo}` : ''}
            </button>
            {e.detalle && <div className="break-all font-mono text-muted-foreground">{e.detalle.slice(0, 200)}</div>}
          </li>
        ))}
      </ul>
    </div>
  )
}
