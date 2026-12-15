import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { FolderOpen, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'

const AGREGAR = '__agregar__'
const CREAR = '__crear__'
const nombreCarpeta = (ruta: string) => ruta.split(/[\\/]/).filter(Boolean).pop() ?? ruta

// Selector de proyecto: «Sin proyecto» (tareas sueltas), las carpetas de la lista, y opciones para agregar o crear una.
export function ProyectoAgente({ cwd, setCwd, proyectos, sinProyecto, className }: {
  cwd: string; setCwd: (c: string) => void; proyectos: string[]; sinProyecto?: string; className?: string
}) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [modo, setModo] = useState<'agregar' | 'crear' | null>(null)
  const [valor, setValor] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const listo = (carpeta: string) => {
    void queryClient.invalidateQueries({ queryKey: ['agente', 'motores'] })
    setCwd(carpeta); setModo(null); setValor('')
  }
  const enviar = async () => {
    if (!valor.trim()) return
    setOcupado(true)
    try {
      const r = await apiFetch<{ carpeta: string }>(`/api/labcron/agente/proyectos${modo === 'crear' ? '/nuevo' : ''}`, {
        method: 'POST', body: JSON.stringify(modo === 'crear' ? { nombre: valor } : { ruta: valor }),
      })
      toast.success(modo === 'crear' ? t('agent.project.created') : t('agent.project.added'))
      listo(r.carpeta)
    } catch (e) { toast.error((e as Error).message) } finally { setOcupado(false) }
  }
  const examinar = async () => {
    setOcupado(true)
    try {
      const r = await apiFetch<{ ruta: string | null }>('/api/labcron/agente/proyectos/examinar', { method: 'POST' })
      if (r.ruta) setValor(r.ruta)
    } catch (e) { toast.error((e as Error).message) } finally { setOcupado(false) }
  }
  const quitar = async () => {
    try {
      await apiFetch(`/api/labcron/agente/proyectos?ruta=${encodeURIComponent(cwd)}`, { method: 'DELETE' })
      toast.success(t('agent.project.removed'))
      setCwd(sinProyecto ?? '')
      void queryClient.invalidateQueries({ queryKey: ['agente', 'motores'] })
    } catch (e) { toast.error((e as Error).message) }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <select aria-label={t('agent.projectLabel')} className={cn(className, 'max-w-56')} value={cwd}
        onChange={e => {
          const v = e.target.value
          if (v === AGREGAR || v === CREAR) { setModo(v === AGREGAR ? 'agregar' : 'crear'); setValor(''); return }
          setCwd(v)
        }}>
        {sinProyecto && <option value={sinProyecto} title={sinProyecto}>{t('agent.project.none')}</option>}
        {proyectos.map(p => <option key={p} value={p} title={p}>{nombreCarpeta(p)}</option>)}
        <option value={AGREGAR}>{t('agent.project.add')}</option>
        <option value={CREAR}>{t('agent.project.create')}</option>
      </select>
      {cwd && cwd !== sinProyecto && !modo && (
        <button type="button" aria-label={t('agent.project.remove')} title={t('agent.project.remove')} className="text-muted-foreground hover:text-foreground" onClick={() => void quitar()}>
          <X className="size-3.5" />
        </button>
      )}
      {modo && (
        <span className="inline-flex items-center gap-1">
          <Input autoFocus className="h-8 w-64" value={valor} onChange={e => setValor(e.target.value)}
            placeholder={modo === 'crear' ? t('agent.project.namePlaceholder') : t('agent.project.pathPlaceholder')}
            onKeyDown={e => { if (e.key === 'Enter') void enviar(); if (e.key === 'Escape') setModo(null) }} />
          {modo === 'agregar' && (
            <Button size="sm" variant="outline" disabled={ocupado} onClick={() => void examinar()} title={t('agent.project.browse')}>
              <FolderOpen className="size-4" />{t('agent.project.browse')}
            </Button>
          )}
          <Button size="sm" disabled={ocupado || !valor.trim()} onClick={() => void enviar()}>{modo === 'crear' ? t('agent.project.createButton') : t('agent.project.addButton')}</Button>
          <Button size="sm" variant="ghost" onClick={() => setModo(null)}>{t('agent.project.cancel')}</Button>
        </span>
      )}
    </span>
  )
}
