import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import StrataCard from '@/components/local/strata-card'
import LlamaCppPanel from '@/components/local/llamacpp-panel'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'

type Motor = 'strata' | 'llamacpp'

// Tarjeta de Arranque: pestañas Strata | llama.cpp para encender un modelo de cualquiera de los dos motores. Uno a la
// vez: el servidor apaga el otro al encender. Instalar, descargar y elegir carpeta se hace en Modelos locales.
export default function ModeloLocalCard({ puedeGestionar }: { puedeGestionar: boolean }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const [elegida, setElegida] = useState<Motor | null>(null)
  const local = useQuery({
    queryKey: ['local-models', 'estado'],
    queryFn: () => apiFetch<{ servidor?: { estado: string } }>('/api/local/estado'),
  })
  // Pestaña inicial: la del motor encendido (llama.cpp si lo está; si no, Strata). Después la elige el usuario.
  const pestana: Motor = elegida ?? (local.data?.servidor?.estado === 'encendido' ? 'llamacpp' : 'strata')
  const pestanas: [Motor, string][] = [['strata', 'Strata'], ['llamacpp', 'llama.cpp']]

  return (
    <Card className="rounded-3xl">
      <CardHeader><CardTitle role="heading" aria-level={2}>{t('modeloLocal.title')}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div role="tablist" aria-label={t('modeloLocal.title')} className="flex flex-wrap gap-2">
          {pestanas.map(([id, nombre]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`modelo-local-${id}`}
              aria-selected={pestana === id}
              aria-controls="modelo-local-panel"
              onClick={() => setElegida(id)}
              className={`rounded-full border px-3 py-1 text-sm font-medium transition-colors ${pestana === id
                ? 'border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'bg-muted/40 hover:bg-muted'}`}
            >
              {nombre}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t('modeloLocal.oneAtATime')}</p>
        <div role="tabpanel" id="modelo-local-panel" aria-labelledby={`modelo-local-${pestana}`}>
          {pestana === 'strata'
            ? <StrataCard compacto incrustado puedeGestionar={puedeGestionar} alConfigurar={() => navigate('/locales#strata')} />
            : <LlamaCppPanel puedeGestionar={puedeGestionar} />}
        </div>
      </CardContent>
    </Card>
  )
}
