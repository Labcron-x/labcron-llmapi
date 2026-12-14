import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'

type Reglas = { autoAprobar: string[]; bloquear: string[] }
const HERRAMIENTAS = ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash', 'WebFetch', 'WebSearch', 'Task']

// Reglas de permisos de una carpeta: herramientas que se aprueban solas y comandos que se rechazan siempre.
export function PanelReglas({ cwd }: { cwd: string }) {
  const { t } = useI18n()
  const reglas = useQuery({
    queryKey: ['agente', 'reglas', cwd],
    queryFn: () => apiFetch<Reglas>(`/api/labcron/agente/reglas?cwd=${encodeURIComponent(cwd)}`),
    enabled: !!cwd,
  })
  if (!cwd) return <p className="p-3 text-xs text-muted-foreground">{t('agent.rules.pickProject')}</p>
  if (!reglas.data) return null
  // La clave reinicia el formulario cuando cambian la carpeta o las reglas guardadas.
  return <FormularioReglas key={`${cwd}|${JSON.stringify(reglas.data)}`} cwd={cwd} inicial={reglas.data} />
}

function FormularioReglas({ cwd, inicial }: { cwd: string; inicial: Reglas }) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [auto, setAuto] = useState<string[]>(inicial.autoAprobar)
  const [bloquear, setBloquear] = useState(inicial.bloquear.join('\n'))
  const guardar = useMutation({
    mutationFn: () => apiFetch<Reglas>('/api/labcron/agente/reglas', {
      method: 'PUT',
      body: JSON.stringify({ cwd, reglas: { autoAprobar: auto, bloquear: bloquear.split('\n').map(l => l.trim()).filter(Boolean) } }),
    }),
    onSuccess: d => { queryClient.setQueryData(['agente', 'reglas', cwd], d); toast.success(t('agent.rules.saved')) },
    onError: e => toast.error((e as Error).message),
  })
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
      <Button size="sm" disabled={guardar.isPending} onClick={() => guardar.mutate()}>{t('agent.rules.save')}</Button>
    </div>
  )
}
