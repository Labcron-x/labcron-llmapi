import { useEffect, useRef, useState } from 'react'
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, pointerWithin, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronUp, GripVertical } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Chain } from '@/components/chain-manager'
import { ConfirmButton } from '@/components/confirm-button'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import { memberProviderLabel, type FallbackEntry } from '@/lib/routing'
import { cn } from '@/lib/utils'
import type { ApiKey } from '../../../../shared/types'
import { ModelPerformance } from './model-performance'
import { ModelStatus } from './model-status'
import { ProfileConnection } from './profile-connection'
import { ProfileOrchestrator } from './profile-orchestrator'
import { nombreVisiblePerfil } from '@/lib/profile-display-name'

// The Default-own-test evaluation status the panel polls while a pass runs
// (T66). `actual`/`ultima` are only sent while/after a pass runs.
interface DefaultEvaluacion {
  corriendo: boolean
  total: number
  hechos: number
  actual?: string
  errores: string[]
  ultima?: string
}

export function ModelProfiles({ keys }: { keys: ApiKey[] | undefined }) {
  const { t, locale } = useI18n()
  const [tab, setTab] = useState<'settings' | 'performance'>('settings')
  const performanceLabel = locale.startsWith('es') ? 'Rendimiento' : 'Performance'
  return (
    <>
      <SegmentedControl
        value={tab} onValueChange={setTab}
        ariaLabel={t('modelConfig.profiles')} className="mb-4"
        options={[
          { value: 'settings', label: t('modelConfig.profiles') },
          { value: 'performance', label: performanceLabel },
        ]}
      />
      <div role="tabpanel" aria-label={t('modelConfig.profiles')} hidden={tab !== 'settings'}>
        {tab === 'settings' && <ModelStatus />}
        <ProfileSettings keys={keys} />
      </div>
      {tab === 'performance' && (
        <div role="tabpanel" aria-label={performanceLabel}><ModelPerformance keys={keys} /></div>
      )}
    </>
  )
}

function ProfileSettings({ keys }: { keys: ApiKey[] | undefined }) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [selectedId, setSelectedId] = useState<number>()
  const profiles = useQuery({
    queryKey: ['profiles'],
    queryFn: () => apiFetch<Chain[]>('/api/profiles'),
  })
  const active = useQuery({
    queryKey: ['profiles', 'active'],
    queryFn: () => apiFetch<{ activeProfileId: number | null }>('/api/profiles/active'),
  })
  const routing = useQuery({
    queryKey: ['fallback', 'routing'],
    queryFn: () => apiFetch<{ strategy: string }>('/api/fallback/routing'),
  })
  // With no active profile set, the Default profile is the one in use.
  const defaultId = profiles.data?.find(item => item.type === 'default')?.id
  const activeId = active.isPending || active.isError
    ? null
    : (active.data?.activeProfileId ?? defaultId ?? null)
  const isActivated = (item: Chain) => activeId === item.id && routing.data?.strategy === 'priority'
  const create = useMutation({
    mutationFn: (name: string) => apiFetch<Chain>('/api/profiles', {
      method: 'POST', body: JSON.stringify({ name, empty: true }),
    }),
    onSuccess: async profile => {
      setName('')
      setSelectedId(profile.id)
      queryClient.setQueryData<Chain[]>(['profiles'], current => [...(current ?? []), profile])
      try {
        await apiFetch(`/api/profiles/${profile.id}`, {
          method: 'PUT', body: JSON.stringify({ routing_strategy: 'priority' }),
        })
      } finally {
        await queryClient.invalidateQueries({ queryKey: ['profiles'] })
      }
    },
  })
  const profile = profiles.data?.find(item => item.id === selectedId) ?? profiles.data?.[0]

  return (
    <>
    <details open className="mb-4 rounded-lg border bg-muted/30 p-4 text-sm">
      <summary className="cursor-pointer font-medium">{t('modelConfig.helpTitle')}</summary>
      <div className="mt-2 space-y-1.5 text-muted-foreground">
        <p>{t('modelConfig.helpIntro')}</p>
        <p>{t('modelConfig.helpStep1')}</p>
        <p>{t('modelConfig.helpStep2')}</p>
        <p>{t('modelConfig.helpStep3')}</p>
        <p>{t('modelConfig.helpStep4')}</p>
      </div>
    </details>
    <div className="grid items-start gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
      <Card>
        <CardContent className="space-y-4">
          <form className="flex gap-2" onSubmit={event => {
            event.preventDefault()
            if (name.trim()) create.mutate(name.trim())
          }}>
            <Input aria-label={t('modelConfig.profileName')} placeholder={t('modelConfig.profileName')}
              required maxLength={20} value={name} onChange={event => setName(event.target.value)} disabled={create.isPending} />
            <Button type="submit" disabled={!name.trim() || create.isPending}>{t('chains.create')}</Button>
          </form>
          {profiles.isPending && <p role="status">{t('common.loading')}</p>}
          {profiles.isError && (
            <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
              {profiles.error.message}
              <Button type="button" variant="outline" size="sm" onClick={() => void profiles.refetch()}>{t('errors.tryAgain')}</Button>
            </p>
          )}
          <ul className="space-y-1">
            {profiles.data?.map(item => (
              <li key={item.id} className="flex items-center gap-2">
                <Button type="button" className="flex-1 justify-start" aria-pressed={item.id === profile?.id}
                  variant={item.id === profile?.id ? 'secondary' : 'ghost'} onClick={() => setSelectedId(item.id)}>
                  {nombreVisiblePerfil(item, t)}
                </Button>
                <Badge variant={isActivated(item) ? 'secondary' : 'outline'}>
                  {isActivated(item) ? t('modelConfig.activated') : t('modelConfig.deactivated')}
                </Badge>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      {profile && <ProfileEditor key={profile.id} profile={profile} keys={keys} profiles={profiles} activated={isActivated(profile)} />}
    </div>
    </>
  )
}

function ProfileEditor({ profile, keys, profiles, activated }: {
  profile: Chain
  keys: ApiKey[] | undefined
  profiles: { data: Chain[] | undefined }
  activated: boolean
}) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const [newName, setNewName] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState<number[] | null>(null)
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const fallbackUrl = `/api/fallback?profile=${profile.id}`
  const chainKey = ['fallback', 'chain', profile.id]
  const chain = useQuery({ queryKey: chainKey, queryFn: () => apiFetch<FallbackEntry[]>(fallbackUrl) })
  const activate = useMutation({
    meta: { silenceToast: true },
    mutationFn: async () => {
      await apiFetch('/api/profiles/active', { method: 'POST', body: JSON.stringify({ profileId: profile.id }) })
      await apiFetch('/api/fallback/routing', { method: 'PUT', body: JSON.stringify({ strategy: 'priority' }) })
    },
    onSuccess: () => {
      toast.success(t('modelConfig.profileActivatedToast', { name: nombreVisiblePerfil(profile, t) }))
      void queryClient.invalidateQueries({ queryKey: ['profiles', 'active'] })
      void queryClient.invalidateQueries({ queryKey: ['fallback', 'routing'] })
      void queryClient.invalidateQueries({ queryKey: ['fallback', 'chain'] })
    },
    onError: (error: Error) => toast.error(`${t('modelConfig.profileActivateError')}: ${error.message}`),
  })
  const deactivate = useMutation({
    meta: { silenceToast: true },
    mutationFn: () => apiFetch('/api/fallback/routing', { method: 'PUT', body: JSON.stringify({ strategy: 'labcron' }) }),
    onSuccess: () => {
      toast.success(t('modelConfig.profileDeactivatedToast'))
      void queryClient.invalidateQueries({ queryKey: ['fallback', 'routing'] })
      void queryClient.invalidateQueries({ queryKey: ['fallback', 'chain'] })
    },
    onError: (error: Error) => toast.error(`${t('modelConfig.profileDeactivateError')}: ${error.message}`),
  })
  const edit = useMutation({
    mutationFn: (changes: { name: string } | { routing_strategy: 'priority' }) => apiFetch<Chain>(`/api/profiles/${profile.id}`, {
      method: 'PUT', body: JSON.stringify(changes),
    }),
    onSuccess: updated => {
      queryClient.setQueryData<Chain[]>(['profiles'], current => current?.map(item => item.id === updated.id ? updated : item))
      setNewName(null)
      return queryClient.invalidateQueries({ queryKey: ['profiles'], exact: true })
    },
  })
  const remove = useMutation({
    mutationFn: () => apiFetch(`/api/profiles/${profile.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.setQueryData<Chain[]>(['profiles'], current => current?.filter(item => item.id !== profile.id))
      return queryClient.invalidateQueries({ queryKey: ['profiles'] })
    },
  })

  const entries = chain.data ?? []
  const providerKeys = keys?.filter(key => key.enabled && !key.keyless) ?? []
  const available = entries.filter(row => providerKeys.some(key => {
    if (key.platform !== row.platform) return false
    if (row.platform !== 'custom') return true
    if (row.endpointScope) return key.baseUrl?.trim().replace(/\/+$/, '') === row.endpointScope
    return row.keyId == null || row.keyId === key.id
  }))
  const byId = new Map(available.map(row => [row.modelDbId, row]))
  const saved = available.filter(row => row.enabled).map(row => row.modelDbId)
  const selected = (draft ?? saved).filter(id => byId.has(id))
  const dirty = selected.length !== saved.length || selected.some((id, index) => id !== saved[index])
  const save = useMutation({
    mutationFn: () => {
      // The endpoint upserts only submitted rows. Keep hidden models and their
      // priorities intact when a provider key goes away.
      const used = new Set(entries.filter(row => row.enabled && !byId.has(row.modelDbId)).map(row => row.priority))
      let priority = 0
      const enabled = selected.map(modelDbId => {
        do { priority += 1 } while (used.has(priority))
        return { modelDbId, priority, enabled: true }
      })
      const disabled = available.filter(row => row.enabled && !selected.includes(row.modelDbId))
        .map(({ modelDbId, priority }) => ({ modelDbId, priority, enabled: false }))
      return apiFetch(fallbackUrl, { method: 'PUT', body: JSON.stringify([...enabled, ...disabled]) })
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: chainKey, exact: true })
      setDraft(null)
    },
  })

  const busy = save.isPending || edit.isPending || remove.isPending || activate.isPending || deactivate.isPending
  const canEditName = profile.type === 'custom'
  const isDefault = profile.type === 'default'
  const term = search.trim().toLowerCase()
  const unselected = available.filter(row => !selected.includes(row.modelDbId) &&
    `${row.displayName} ${row.modelId} ${memberProviderLabel(row, available)}`.toLowerCase().includes(term))

  // T66: the Default profile's own-test capacity evaluation. It spends the
  // operators' free quota, so it is a manual trigger, not a poll: while a pass
  // runs the status endpoint is polled every 3 s, and the button stays hidden.
  const evalState = useQuery({
    queryKey: ['profiles', 'default', 'evaluacion'],
    queryFn: () => apiFetch<DefaultEvaluacion>('/api/profiles/default/evaluacion'),
    enabled: isDefault,
    refetchInterval: (query) => (query.state.data?.corriendo ? 3000 : false),
  })
  const runEval = useMutation({
    meta: { silenceToast: true },
    mutationFn: () => apiFetch('/api/profiles/default/evaluar', {
      method: 'POST', body: JSON.stringify({}),
    }),
    onSuccess: () => { void evalState.refetch() },
    onError: (error: Error & { status?: number }) => {
      // 409 = a pass is already running: the status poll below already shows it,
      // so just nudge the refresh and say so; anything else is a real failure.
      if (error.status === 409) {
        toast.info(t('modelConfig.evaluateAlreadyRunning'))
        void evalState.refetch()
      } else {
        toast.error(`${t('modelConfig.evaluateError')}: ${error.message}`)
      }
    },
  })
  const evalData = evalState.data
  const prevCorriendo = useRef(false)
  // When a pass just finished (corriendo true→false) the Default chain was
  // re-sorted by capacity, so refresh the profile's queries to show the new order.
  useEffect(() => {
    const corriendo = evalData?.corriendo ?? false
    if (prevCorriendo.current && !corriendo) {
      void queryClient.invalidateQueries({ queryKey: ['profiles'] })
      void queryClient.invalidateQueries({ queryKey: ['fallback'] })
    }
    prevCorriendo.current = corriendo
  }, [evalData?.corriendo, queryClient])

  function move(index: number, offset: number) {
    const ordered = [...selected]
    const [modelDbId] = ordered.splice(index, 1)
    ordered.splice(index + offset, 0, modelDbId)
    setDraft(ordered)
  }

  function handleDragEnd({ active, over }: DragEndEvent) {
    if (busy || isDefault || !over || active.id === over.id) return
    const from = selected.findIndex(id => id === active.id)
    const to = selected.findIndex(id => id === over.id)
    if (from >= 0 && to >= 0) move(from, to - from)
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">{nombreVisiblePerfil(profile, t)}</h2>
            <div className="flex gap-2">
              {activated ? (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => deactivate.mutate()}>{t('modelConfig.deactivate')}</Button>
              ) : (
                <Button size="sm" disabled={busy} onClick={() => activate.mutate()}>{t('modelConfig.activate')}</Button>
              )}
              {canEditName && newName === null && (
                <div className="flex gap-1">
                  <Button type="button" variant="ghost" size="sm" disabled={busy}
                    onClick={() => setNewName(profile.name)}>{t('playgroundSessions.rename')}</Button>
                  <ConfirmButton size="sm" disabled={busy} onConfirm={() => remove.mutate()}>{t('common.delete')}</ConfirmButton>
                </div>
              )}
            </div>
          </div>
          {newName !== null && (
            <form className="flex flex-wrap gap-2" onSubmit={event => {
              event.preventDefault()
              if (newName.trim() && newName.trim() !== profile.name) edit.mutate({ name: newName.trim() })
            }}>
              <Input className="w-auto max-w-full" aria-label={t('modelConfig.profileName')} required maxLength={20}
                value={newName} onChange={event => setNewName(event.target.value)} disabled={busy} />
              <Button type="submit" size="sm" disabled={!newName.trim() || newName.trim() === profile.name || busy}>{t('common.save')}</Button>
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setNewName(null)}>{t('common.cancel')}</Button>
            </form>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {isDefault && (
            <div className="rounded-lg border bg-muted/50 p-3 text-xs text-muted-foreground space-y-2">
              <p className="font-medium text-foreground">{t('modelConfig.defaultHowTitle')}</p>
              <p>{t('modelConfig.defaultHowBody')}</p>
              <p>{t('modelConfig.evaluateWarning')}</p>
              {evalData?.corriendo ? (
                <p role="status" className="font-medium text-foreground">
                  {t('modelConfig.evaluateProgress', { hechos: evalData.hechos, total: evalData.total })}
                  {evalData.actual ? ` · ${evalData.actual}` : ''}
                </p>
              ) : (
                <Button type="button" size="sm" variant="outline" className="w-full sm:w-auto"
                  disabled={runEval.isPending} onClick={() => runEval.mutate()}>
                  {t('modelConfig.evaluateNow')}
                </Button>
              )}
            </div>
          )}
          {chain.isPending && <p role="status">{t('common.loading')}</p>}
          {chain.isError && (
            <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
              {chain.error.message}
              <Button type="button" variant="outline" size="sm" onClick={() => void chain.refetch()}>{t('errors.tryAgain')}</Button>
            </p>
          )}
          {chain.isSuccess && keys && (available.length ? (
            <>
              <Input type="search" aria-label={t('playground.searchModels')} placeholder={t('playground.searchModels')}
                value={search} onChange={event => setSearch(event.target.value)} />
              <DndContext sensors={sensors} onDragEnd={handleDragEnd}
                collisionDetection={args => args.pointerCoordinates ? pointerWithin(args) : closestCenter(args)}>
                <SortableContext items={selected} strategy={verticalListSortingStrategy}>
                  <ul className="max-h-96 divide-y overflow-y-auto rounded-lg border">
                    {[...selected.map(id => byId.get(id)!), ...unselected].map(row => {
                      const index = selected.indexOf(row.modelDbId)
                      return (
                        <ProfileModelRow key={row.modelDbId} row={row} provider={memberProviderLabel(row, available)}
                          index={index} count={selected.length} busy={busy} onMove={offset => move(index, offset)}
                          onToggle={checked => setDraft(checked ? [...selected, row.modelDbId] : selected.filter(id => id !== row.modelDbId))}
                          readOnly={isDefault} />
                      )
                    })}
                  </ul>
                </SortableContext>
              </DndContext>
              {term && !unselected.length && <p className="text-sm text-muted-foreground">{t('models.noMatches')}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" disabled={!dirty || busy} onClick={() => save.mutate()}>{t('common.saveChanges')}</Button>
                {dirty && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setDraft(null)}>{t('common.discard')}</Button>}
                {profile.routing_strategy !== 'priority' && (
                  <Button type="button" size="sm" variant="outline" disabled={busy}
                    onClick={() => edit.mutate({ routing_strategy: 'priority' })}>
                    {t('strategies.title')} · {t('strategies.manual')}
                  </Button>
                )}
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('models.noModelsTitle')} · <Link to="/keys" className="underline">{t('nav.keys')}</Link>
            </p>
          ))}
        </CardContent>
      </Card>
      <ProfileConnection name={profile.name} />
      <ProfileOrchestrator profile={profile} profiles={profiles} />
    </div>
  )
}

function ProfileModelRow({ row, provider, index, count, busy, onMove, onToggle, readOnly }: {
  row: FallbackEntry
  provider: string
  index: number
  count: number
  busy: boolean
  onMove: (offset: number) => void
  onToggle: (checked: boolean) => void
  readOnly?: boolean
}) {
  const { t } = useI18n()
  const selected = index >= 0
  const canDrag = selected && count > 1 && !busy && !readOnly
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging, isOver, activeIndex } =
    useSortable({ id: row.modelDbId, disabled: { draggable: !canDrag, droppable: !canDrag } })

  // Capacidad label for Default profile (T64, optional)
  const capacidad = (row as FallbackEntry & {
    capacidad?: { puntaje: number; nivel: 'potente' | 'equilibrado' | 'ligero'; estimado?: boolean }
  }).capacidad
  const NIVEL_LABELS: Record<string, string> = { potente: 'capPotente', equilibrado: 'capEquilibrado', ligero: 'capLigero' }

  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('relative flex min-h-12 items-center gap-2 px-3 py-2', isDragging && 'z-10 bg-card ring-2 ring-inset ring-primary')}>
      {isOver && activeIndex !== index && (
        <span aria-hidden="true" className={cn('pointer-events-none absolute inset-x-2 z-20 h-0.5 bg-primary',
          activeIndex > index ? 'top-0' : 'bottom-0')} />
      )}
      <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={selected} disabled={busy}
          onChange={event => onToggle(event.target.checked)} />
        <span className="min-w-0 break-all">
          {row.displayName} <span className="text-xs text-muted-foreground">· {provider}</span>
        </span>
      </label>
      {capacidad && (
        <Badge variant="secondary" className="shrink-0">
          {t(`modelConfig.${NIVEL_LABELS[capacidad.nivel] ?? 'capEquilibrado'}`)} · {Math.round(capacidad.puntaje * 100)} %{capacidad.estimado ? ` ${t('modelConfig.capEstimated')}` : ''}
        </Badge>
      )}
      {index === 0 && <Badge variant="secondary">{t('modelConfig.primary')}</Badge>}
      {selected && !readOnly && (
        <div className="flex shrink-0">
          <Button {...attributes} {...listeners} ref={setActivatorNodeRef} type="button" variant="ghost" size="icon-xs"
            className="cursor-grab touch-none text-muted-foreground active:cursor-grabbing" disabled={!canDrag}
            aria-label={`${t('models.dragToReorderGroup')} ${row.displayName}`} title={t('models.dragToReorder')}>
            <GripVertical />
          </Button>
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`${t('embeddings.moveUp')} ${row.displayName}`}
            disabled={busy || index === 0} onClick={() => onMove(-1)}><ChevronUp /></Button>
          <Button type="button" variant="ghost" size="icon-xs" aria-label={`${t('embeddings.moveDown')} ${row.displayName}`}
            disabled={busy || index === count - 1} onClick={() => onMove(1)}><ChevronDown /></Button>
        </div>
      )}
    </li>
  )
}
