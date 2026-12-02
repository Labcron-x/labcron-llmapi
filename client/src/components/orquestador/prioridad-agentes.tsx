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

type Agente = { id: string; activo: boolean }
type Prioridad = { agentes: Agente[] }
const ruta = '/api/labcron/orquestador-prioridad'
const queryKey = ['labcron', 'orquestador-prioridad']
const NOMBRES = new Map([['labcron', 'Labcron LLM Router']])

function FilaAgente({ agente, indice, total, guardando, mover, activar }: {
  agente: Agente
  indice: number
  total: number
  guardando: boolean
  mover: (offset: number) => void
  activar: (activo: boolean) => void
}) {
  const { t, locale } = useI18n()
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: agente.id, disabled: guardando })
  const posicion = t('orquestador.priorityPosition', { position: new Intl.NumberFormat(locale).format(indice + 1) })
  const nombre = NOMBRES.get(agente.id) ?? agente.id

  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('relative flex min-h-12 items-center gap-2 px-2 py-2 sm:gap-3 sm:px-3', isDragging && 'z-10 bg-card ring-2 ring-inset ring-primary')}>
      <Button {...attributes} {...listeners} ref={setActivatorNodeRef} type="button" variant="ghost" size="icon-xs"
        className="shrink-0 cursor-grab touch-none text-muted-foreground active:cursor-grabbing" disabled={guardando}
        aria-label={`${t('models.dragToReorder')} ${nombre}`}><GripVertical /></Button>
      <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{posicion}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5">
        <span className="break-all text-sm font-medium">{nombre}</span>
        {nombre !== agente.id && <code className="text-xs text-muted-foreground">{agente.id}</code>}
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', agente.activo ? 'bg-emerald-500' : 'bg-gray-500')} />
          {t(agente.activo ? 'common.active' : 'common.inactive')}
        </span>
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
  const consulta = useQuery({ queryKey, queryFn: ({ signal }) => apiFetch<Prioridad>(ruta, { signal }) })
  const guardados = consulta.data?.agentes
  const agentes = borrador ?? guardados ?? []
  const cambios = borrador?.some((a, i) => a.id !== guardados?.[i]?.id || a.activo !== guardados?.[i]?.activo) ?? false
  const guardar = useMutation({
    onMutate: () => queryClient.cancelQueries({ queryKey }),
    mutationFn: (agentes: Agente[]) => apiFetch<Prioridad>(ruta, { method: 'PUT', body: JSON.stringify({ agentes }) }),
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
                  activar={activo => editar(agentes.map(a => a.id === agente.id ? { ...a, activo } : a))} />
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
