import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { DiscoverModelsDialog } from '@/components/keys/discover-models-dialog'
import { Button } from '@/components/ui/button'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'

type Modelo = {
  id: number
  platform: string
  endpointScope: string | null
  displayName: string | null
  modelId: string
  enabled: boolean
}

export function ModelosPagados({ baseUrl, keyId, nombre, abrirAlCargar }: { baseUrl: string; keyId: number; nombre: string; abrirAlCargar?: boolean }) {
  const [abierto, setAbierto] = useState(abrirAlCargar ?? false)
  const queryClient = useQueryClient()
  const { data, isPending, isError } = useQuery<Modelo[]>({
    queryKey: ['models'],
    queryFn: () => apiFetch('/api/models'),
  })
  const cambiarModelo = useMutation({
    mutationFn: ({ id, enabled }: { id: number; enabled: boolean }) =>
      apiFetch(`/api/models/${id}`, { method: 'PATCH', body: JSON.stringify({ enabled }) }),
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: ['models'] }),
      queryClient.invalidateQueries({ queryKey: ['fallback'] }),
      queryClient.invalidateQueries({ queryKey: ['keys'] }),
    ]),
    onError: error => toast.error(error.message),
  })

  const modelos = Array.isArray(data) ? data.filter(modelo => {
    if (modelo.platform !== 'custom' || !modelo.endpointScope) return false
    try {
      return new URL(modelo.endpointScope).hostname === new URL(baseUrl).hostname
    } catch {
      return false
    }
  }) : []

  return (
    <section aria-label={`Modelos de ${nombre}`} className="mt-2 space-y-2 text-xs">
      {isPending ? (
        <p className="text-muted-foreground">Cargando modelos…</p>
      ) : isError || !Array.isArray(data) ? (
        <p className="text-muted-foreground">No se pudieron cargar los modelos.</p>
      ) : (
        <>
          <p className="font-medium">Modelos que usa el router:</p>
          {modelos.length > 0 && (
            <ul className="space-y-1">
              {modelos.map(modelo => (
                <li key={modelo.id}>
                  <label className="inline-flex items-start gap-2 break-all">
                    <input
                      type="checkbox"
                      checked={modelo.enabled}
                      disabled={cambiarModelo.isPending}
                      onChange={event => cambiarModelo.mutate({ id: modelo.id, enabled: event.currentTarget.checked })}
                    />
                    {modelo.displayName || modelo.modelId}
                  </label>
                </li>
              ))}
            </ul>
          )}
          {!modelos.some(modelo => modelo.enabled) && (
            <p role="status" className="mt-1 w-full rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-left text-xs">
              Sin modelos activos: el router no usará esta key. Elige al menos uno.
            </p>
          )}
        </>
      )}
      <Button type="button" variant="outline" size="sm" onClick={() => setAbierto(true)}>
        Elegir modelos
      </Button>
      {abierto && (
        <DiscoverModelsDialog
          open={abierto}
          onOpenChange={setAbierto}
          endpoint={{ keyId }}
          onRegistered={() => {
            queryClient.invalidateQueries({ queryKey: ['models'] })
            queryClient.invalidateQueries({ queryKey: ['fallback'] })
          }}
        />
      )}
    </section>
  )
}
