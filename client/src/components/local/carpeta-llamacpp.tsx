import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'

export type AlmacenamientoLocal = {
  carpeta: string
  porDefecto: string
  automatica: boolean
  libresGb: number
  opciones: { carpeta: string; libresGb: number }[]
}

// Dónde guarda llama.cpp los modelos que descarga (un disco con espacio o uno más rápido). Cambiarla con el motor
// encendido lo reinicia; lo ya descargado en la carpeta anterior no se mueve.
export default function CarpetaLlamaCpp({ puedeGestionar }: { puedeGestionar: boolean }) {
  const { locale, t } = useI18n()
  const queryClient = useQueryClient()
  const estado = useQuery({
    queryKey: ['local-models', 'estado'],
    queryFn: () => apiFetch<{ almacenamiento?: AlmacenamientoLocal }>('/api/local/estado'),
  })
  const cambiar = useMutation({
    meta: { silenceToast: true },
    mutationFn: (carpeta: string | null) => apiFetch('/api/local/ajustes', { method: 'PUT', body: JSON.stringify({ carpeta }) }),
    onError: (error: Error) => toast.error(error.message),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ['local-models'] }) },
  })
  const almacenamiento = estado.data?.almacenamiento
  if (!almacenamiento) return null

  const gb = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  const titulo = t('modeloLocal.storageTitle')
  return (
    <div className="space-y-1">
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{titulo}</span>
        <select
          aria-label={titulo}
          value={almacenamiento.automatica ? '' : almacenamiento.carpeta}
          disabled={!puedeGestionar || cambiar.isPending}
          onChange={(event) => cambiar.mutate(event.target.value === '' ? null : event.target.value)}
          className="h-9 max-w-full rounded-md border bg-background px-2 text-sm"
        >
          <option value="">{t('modeloLocal.storageDefault', { carpeta: almacenamiento.porDefecto })}</option>
          {almacenamiento.opciones
            .filter(opcion => opcion.carpeta.toLowerCase() !== almacenamiento.porDefecto.toLowerCase())
            .map(opcion => (
              <option key={opcion.carpeta} value={opcion.carpeta}>
                {t('modeloLocal.storageOption', { carpeta: opcion.carpeta, gb: gb.format(opcion.libresGb) })}
              </option>
            ))}
        </select>
      </label>
      <p className="text-xs text-muted-foreground">
        {t('modeloLocal.storageFree', { gb: gb.format(almacenamiento.libresGb), carpeta: almacenamiento.carpeta })}
      </p>
    </div>
  )
}
