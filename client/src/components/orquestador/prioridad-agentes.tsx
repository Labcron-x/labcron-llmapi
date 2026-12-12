import { useState } from 'react'
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, pointerWithin, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronUp, GripVertical } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'

type Agente = {
  id: string
  activo: boolean
  modelo?: string | null
  razonamiento?: string
  predeterminado?: string | null
  motor?: { nombre: 'llama.cpp' | 'Strata'; modelo: string } | null
}
type Prioridad = { agentes: Agente[] }
type Modelos = { modelos: string[]; error?: string }
type ModelosCodex = { modelos: string[]; razonamientos?: Record<string, string[]>; predeterminadoCli?: string; error?: string }
const ruta = '/api/labcron/orquestador-prioridad'
const rutaModelos = (id: string) => `/api/labcron/orquestador-modelos/${encodeURIComponent(id)}`
const queryKey = ['labcron', 'orquestador-prioridad']
const NOMBRES = new Map([['labcron', 'Labcron LLM Router']])
const PREDETERMINADO = '__predeterminado__'
const OTRO = '__otro__'

function FilaAgente({ agente, indice, total, guardando, mover, activar, cambiarModelo }: {
  agente: Agente
  indice: number
  total: number
  guardando: boolean
  mover: (offset: number) => void
  activar: (activo: boolean) => void
  cambiarModelo: (modelo: string | null, razonamiento?: string) => void
}) {
  const { t, locale } = useI18n()
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: agente.id, disabled: guardando })
  const [listaAbierta, setListaAbierta] = useState(false)
  const [otro, setOtro] = useState(false)
  const [textoOtro, setTextoOtro] = useState('')
  const [razonamientoSeleccionado, setRazonamientoSeleccionado] = useState<string | null>(null)
  const esCodex = agente.id === 'codex'
  const modelosQuery = useQuery({
    queryKey: ['labcron', 'orquestador-modelos', agente.id],
    queryFn: ({ signal }) => esCodex
      ? apiFetch<ModelosCodex>(rutaModelos(agente.id), { signal })
      : apiFetch<Modelos>(rutaModelos(agente.id), { signal }),
    enabled: listaAbierta,
  }) as { data?: Modelos | ModelosCodex }
  const opciones = (modelosQuery.data as Modelos | undefined)?.modelos ?? (modelosQuery.data as ModelosCodex | undefined)?.modelos ?? []
  const guardado = agente.modelo ?? null
  const predeterminado = agente.predeterminado ?? null
  const noAparece = guardado !== null && modelosQuery.data && !opciones.includes(guardado)
  const textoModelo = guardado ?? (predeterminado
    ? t('orquestador.priorityModelDefault', { model: predeterminado })
    : t('orquestador.priorityModelDefaultEmpty'))
  const seleccion = otro ? OTRO : guardado ?? PREDETERMINADO
  const razonamientosDelModelo = (modelosQuery.data as ModelosCodex | undefined)?.razonamientos?.[guardado ?? ''] ?? []
  const [modeloSeleccionado, setModeloSeleccionado] = useState<string | null>(guardado ?? null)

  const posicion = t('orquestador.priorityPosition', { position: new Intl.NumberFormat(locale).format(indice + 1) })
  const nombre = agente.id === 'local' ? t('modeloLocal.title') : NOMBRES.get(agente.id) ?? agente.id

  function elegirModelo(valor: string) {
    setListaAbierta(true)
    if (valor === PREDETERMINADO) {
      setOtro(false)
      setTextoOtro('')
      setModeloSeleccionado(null)
      setRazonamientoSeleccionado(null)
      cambiarModelo(null)
    } else if (valor === OTRO) {
      setOtro(true)
      setTextoOtro(guardado ?? '')
      if (!modeloSeleccionado) setModeloSeleccionado(guardado ?? null)
    } else {
      setOtro(false)
      setTextoOtro('')
      setModeloSeleccionado(valor)
      setRazonamientoSeleccionado(null)
      const valorFinal = razonamientoSeleccionado ? `${valor}@${razonamientoSeleccionado}` : valor
      cambiarModelo(valorFinal)
    }
  }

  function elegirRazonamiento(valor: string) {
    if (valor === PREDETERMINADO) {
      setRazonamientoSeleccionado(null)
    } else {
      setRazonamientoSeleccionado(valor)
    }
    if (!esCodex) return
    if (!modeloSeleccionado) {
      cambiarModelo(null, valor ? `@${valor}` : undefined)
    } else {
      const valorFinal = valoModeloATexto(modeloSeleccionado, valor ? `@${valor}` : undefined)
      cambiarModelo(valorFinal)
    }
  }

  function valoModeloATexto(modelo: string, razonamiento: string | undefined): string {
    if (!razonamiento) return modelo
    return `${modelo}${razonamiento}`
  }

  const opcionesRazonamiento = razonamientosDelModelo.length > 0
    ? [{ valor: PREDETERMINADO, texto: t('orquestador.priorityReasoningDefault', { name: nombre }) }, ...razonamientosDelModelo.map(r => ({ valor: r, texto: `@${r}` }))]
    : []

  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('relative flex min-h-12 items-center gap-2 px-2 py-2 sm:gap-3 sm:px-3', isDragging && 'z-10 bg-card ring-2 ring-inset ring-primary')}>
      <Button {...attributes} {...listeners} ref={setActivatorNodeRef} type="button" variant="ghost" size="icon-xs"
        className="shrink-0 cursor-grab touch-none text-muted-foreground active:cursor-grabbing" disabled={guardando}
        aria-label={`${t('models.dragToReorder')} ${nombre}`}><GripVertical /></Button>
      <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{posicion}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
          <span className="break-all text-sm font-medium">{nombre}</span>
          {nombre !== agente.id && <code className="text-xs text-muted-foreground">{agente.id}</code>}
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', agente.activo ? 'bg-emerald-500' : 'bg-gray-500')} />
            {t(agente.activo ? 'common.active' : 'common.inactive')}
          </span>
        </div>
        {agente.id === 'local' && agente.motor && (
          <p className="break-words text-xs text-muted-foreground">
            {t('orquestador.localEngine', { motor: agente.motor.nombre, modelo: agente.motor.modelo })}
          </p>
        )}
        {agente.id !== 'local' && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span>{t('orquestador.priorityModel', { model: textoModelo })}</span>
            <select value={seleccion} disabled={guardando} onFocus={() => setListaAbierta(true)}
              onMouseDown={() => setListaAbierta(true)} onChange={event => elegirModelo(event.target.value)}
              aria-label={t('orquestador.priorityModelChoose', { name: nombre })}
              className="max-w-full rounded-md border bg-background px-2 py-1 text-xs text-foreground">
              <option value={PREDETERMINADO}>{t('orquestador.priorityModelDefaultEmpty')}</option>
              {guardado !== null && !opciones.includes(guardado) && <option value={guardado}>{guardado}</option>}
              {opciones.map(modelo => <option key={modelo} value={modelo}>{modelo}</option>)}
              <option value={OTRO}>{t('orquestador.priorityModelOther')}</option>
            </select>
            {otro && (
              <input type="text" value={textoOtro} maxLength={120} disabled={guardando}
                onChange={event => { setTextoOtro(event.target.value); cambiarModelo(event.target.value) }}
                aria-label={t('orquestador.priorityModelOther')}
                className="w-44 rounded-md border bg-background px-2 py-1 text-xs text-foreground" />
            )}
            {esCodex && opcionesRazonamiento.length > 0 && (
              <select value={razonamientoSeleccionado ?? PREDETERMINADO} disabled={guardando}
                onChange={event => elegirRazonamiento(event.target.value)}
                aria-label={t('orquestador.priorityReasoning', { name: nombre })}
                className="rounded-md border bg-background px-2 py-1 text-xs text-foreground">
                {opcionesRazonamiento.map(r => <option key={r.valor} value={r.valor}>{r.texto}</option>)}
              </select>
            )}
            {noAparece && <span className="text-amber-600">{t('orquestador.priorityModelMissing')}</span>}
            {modelosQuery.data?.error && <span>{t('orquestador.priorityModelListError')}</span>}
          </div>
        )}
      </div>
      <div className="flex shrink-0">
        <Button type="button" variant="ghost" size="icon-xs" aria-label={`${t('embeddings.moveUp')} ${nombre}`}
          disabled={guardando || indice === 0} onClick={() => mover(-1)}><ChevronUp /></Button>
        <Button type="button" variant="ghost" size="icon-xs" aria-label={`${t('embeddings.moveDown')} ${nombre}`}
          disabled={guardando || indice === total - 1} onClick={() => mover(1)}><ChevronDown /></Button>
      </div>
      <Switch aria-label={nombre} checked={agente.activo} disabled={guardando} onCheckedChange={activar} />
    </li>
  )
}

export function PrioridadAgentes() {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [borrador, setBorrador] = useState<Agente[] | null>(null)
  const consulta = useQuery({ queryKey, queryFn: ({ signal }) => apiFetch<Prioridad>(ruta, { signal }), staleTime: 0 })
  const guardados = consulta.data?.agentes
  const agentes = borrador ?? guardados ?? []
  const cambios = borrador?.some((a, i) => a.id !== guardados?.[i]?.id || a.activo !== guardados?.[i]?.activo
    || (a.modelo ?? null) !== (guardados?.[i]?.modelo ?? null)) ?? false
  const guardar = useMutation({
    onMutate: () => queryClient.cancelQueries({ queryKey }),
    mutationFn: (agentes: Agente[]) => apiFetch<Prioridad>(ruta, {
      method: 'PUT',
      body: JSON.stringify({ agentes: agentes.map(({ id, activo, modelo }) => ({ id, activo, modelo })) }),
    }),
    onSuccess: data => {
      queryClient.setQueryData(queryKey, data)
      setBorrador(null)
    },
  })
  const sensors = useSensors(useSensor(PointerSensor), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))

  function editar(filas: Agente[]) {
    guardar.reset()
    setBorrador(filas)
  }

  function soltar({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return
    const origen = agentes.findIndex(a => a.id === active.id)
    const destino = agentes.findIndex(a => a.id === over.id)
    if (origen >= 0 && destino >= 0) editar(arrayMove(agentes, origen, destino))
  }

  return (
    <section aria-labelledby="orquestador-prioridad" className="space-y-4 rounded-3xl border bg-card p-4 sm:p-6">
      <div>
        <h2 id="orquestador-prioridad" className="text-lg font-semibold">{t('orquestador.priorityTitle')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t('orquestador.priorityHelp')}</p>
      </div>
      {guardados && (
        <DndContext sensors={sensors} onDragEnd={soltar}
          collisionDetection={args => args.pointerCoordinates ? pointerWithin(args) : closestCenter(args)}>
          <SortableContext items={agentes} strategy={verticalListSortingStrategy}>
            <ol className="divide-y rounded-xl border">
              {agentes.map((agente, indice) => (
                <FilaAgente key={agente.id} agente={agente} indice={indice} total={agentes.length} guardando={guardar.isPending}
                  mover={offset => editar(arrayMove(agentes, indice, indice + offset))}
                  activar={activo => editar(agentes.map(a => a.id === agente.id ? { ...a, activo } : a))}
                  cambiarModelo={modelo => editar(agentes.map(a => a.id === agente.id ? { ...a, modelo } : a))} />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="sm" disabled={!cambios || guardar.isPending} onClick={() => guardar.mutate(agentes)}>
          {t('common.save')}
        </Button>
        <p role="status" className={cn('text-sm', guardar.isError || consulta.isError ? 'text-destructive' : 'text-muted-foreground')}>
          {guardar.isError ? t('orquestador.prioritySaveError')
            : consulta.isError ? t('orquestador.priorityLoadError')
            : consulta.isPending ? t('common.loading')
            : guardar.isPending ? t('common.saving')
            : cambios ? t('common.unsavedChanges')
            : guardar.isSuccess ? t('orquestador.prioritySaved') : null}
        </p>
      </div>
    </section>
  )
}