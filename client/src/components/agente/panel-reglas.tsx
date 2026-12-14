import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'

type Reglas = { autoAprobar: string[]; bloquear: string[] }
const HERRAMIENTAS = ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash', 'WebFetch', 'WebSearch', 'Task']

export function PanelReglas({ cwd }: { cwd: string }) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const clave = ['agente', 'reglas', cwd]
  const reglas = useQuery({
    queryKey: clave,
    queryFn: () => apiFetch<Reglas>(`/api/labcron/agente/reglas?cwd=${encodeURIComponent(cwd)}`),
    enabled: !!cwd,
  })
  const [auto, setAuto] = useState<string[]>([])
  const [bloquear, setBloquear] = useState('')
  useEffect(() => {
    if (!reglas.data) return
    setAuto(reglas.data.autoAprobar)
    setBloquear(reglas.data.bloquear.join('\n'))
  }, [reglas.data])
  const guardar = useMutation({
    mutationFn: () => apiFetch<Reglas>('/api/labcron/agente/reglas', {
      method: 'PUT',
      body: JSON.stringify({ cwd, reglas: { autoAprobar: auto, bloquear: bloquear.split('\n').map(l => l.trim()).filter(Boolean) } }),
    }),
    onSuccess: d => { queryClient.setQueryData(clave, d); toast.success(t('agent.rules.saved')) },
    onError: e => toast.error((e as Error).message),
  })

  if (!cwd) return <p className="p-3 text-xs text-muted-foreground">{t('agent.rules.pickProject')}</p>
  return (
    <div className="space-y-3 overflow-y-auto p-3 text-xs">
      <p className="text-muted-foreground">{t('agent.rules.help')}</p>
      <fieldset className="space-y-1">
        <legend className="font-medium">{t('agent.rules.auto')}</legend>
        {HERRAMIENTAS.map(h => (
          <label key={h} className="flex items-center gap-2">
            <input type="checkbox" checked={auto.includes(h)} onChange={e => setAuto(a => (e.target.checked ? [...a, h] : a.filter(x => x !== h)))} />
            <span className="font-mono">{h}</span>
          </label>
        ))}
      </fieldset>
      <label className="block space-y-1">
        <span className="font-medium">{t('agent.rules.block')}</span>
        <Textarea rows={4} value={bloquear} placeholder={'git push --force\nrm -rf\ngit reset --hard'} onChange={e => setBloquear(e.target.value)} />
      </label>
      <p className="text-muted-foreground">{t('agent.rules.codexNote')}</p>
      <Button size="sm" disabled={guardar.isPending || !reglas.data} onClick={() => guardar.mutate()}>{t('agent.rules.save')}</Button>
    </div>
  )
}