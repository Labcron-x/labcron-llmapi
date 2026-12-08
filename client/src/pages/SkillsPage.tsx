import { Fragment, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Loader2, Search } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { toast } from '@/lib/toast'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { PageHeader } from '@/components/page-header'

type SkillType = 'skill' | 'agente' | 'comando'
type SkillSource = 'ecc' | 'orquestador' | 'propia'

interface SkillItem {
  tipo: SkillType
  nombre: string
  descripcion: string
  descripcionEs?: string
  categoria: string
  fuente: SkillSource
  activa: boolean
  tokens: number
  protegida: boolean
  uso?: string
}

interface SkillsResponse {
  items: SkillItem[]
  totalActivosTokens: number
  ecc: { instalado: boolean; commit?: string }
}

const FUENTE_LABEL: Record<SkillSource, string> = {
  ecc: 'Lab',
  orquestador: 'Orquestador',
  propia: 'Propia',
}

const FUENTE_FILTRO_LABEL: Record<'todas' | SkillSource, string> = {
  todas: 'Todas las fuentes',
  ecc: FUENTE_LABEL.ecc,
  orquestador: FUENTE_LABEL.orquestador,
  propia: 'Propias',
}

const CATEGORIAS = [
  { id: 'ahorro', label: 'Ahorro de tokens y costos' },
  { id: 'desarrollo', label: 'Desarrollo y código' },
  { id: 'pruebas', label: 'Pruebas y calidad' },
  { id: 'seguridad', label: 'Seguridad' },
  { id: 'frontend', label: 'Frontend y diseño' },
  { id: 'backend', label: 'Backend, APIs y datos' },
  { id: 'devops', label: 'DevOps, despliegue e infraestructura' },
  { id: 'ia', label: 'IA, agentes y LLM' },
  { id: 'docs', label: 'Documentación y escritura' },
  { id: 'negocio', label: 'Negocio, marketing y contenido' },
  { id: 'productividad', label: 'Productividad y flujo de trabajo' },
  { id: 'otros', label: 'Otros' },
] as const

type CategoriaId = typeof CATEGORIAS[number]['id']
type Categoria = 'todas' | CategoriaId

const CATEGORIA_LABEL: Record<CategoriaId, string> = Object.fromEntries(
  CATEGORIAS.map(({ id, label }) => [id, label]),
) as Record<CategoriaId, string>

function categoriaDe(item: SkillItem): CategoriaId {
  return CATEGORIAS.some((c) => c.id === item.categoria) ? item.categoria as CategoriaId : 'otros'
}

const TIPO_LABEL: Record<'todos' | SkillType, string> = {
  todos: 'Todos los tipos',
  skill: 'Skills',
  agente: 'Agentes',
  comando: 'Comandos',
}

const TIPO_BADGE: Record<SkillType, string> = {
  skill: 'Skill',
  agente: 'Agente',
  comando: 'Comando',
}

function fuenteVariant(fuente: SkillSource): 'default' | 'secondary' | 'outline' {
  if (fuente === 'ecc') return 'default'
  if (fuente === 'orquestador') return 'secondary'
  return 'outline'
}

export default function SkillsPage() {
  const queryClient = useQueryClient()
  const [q, setQ] = useState('')
  const [fuente, setFuente] = useState<'todas' | SkillSource>('todas')
  const [categoria, setCategoria] = useState<Categoria>('todas')
  const [tipo, setTipo] = useState<'todos' | SkillType>('todos')
  const [estado, setEstado] = useState<'todas' | 'activas' | 'inactivas'>('todas')

  const { data, isLoading } = useQuery<SkillsResponse>({
    queryKey: ['skills'],
    queryFn: () => apiFetch('/api/skills'),
    // El Lab se trae solo al arrancar Labcron: mientras no esté, revisar cada 5 s para mostrarlo apenas llegue.
    refetchInterval: (query) => (query.state.data && !query.state.data.ecc.instalado ? 5000 : false),
  })

  const toggle = useMutation({
    mutationFn: (body: { tipo: SkillType; nombre: string; activa: boolean }) =>
      apiFetch<{ item: SkillItem }>('/api/skills/toggle', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ['skills'] }) },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const syncEcc = useMutation({
    mutationFn: () => apiFetch<{ ecc: { instalado: boolean; commit?: string } }>('/api/skills/ecc/sync', { method: 'POST' }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['skills'] })
      toast.success(res.ecc.commit ? `Lab actualizado (${res.ecc.commit})` : 'Lab actualizado')
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const items = useMemo(() => {
    const all = data?.items ?? []
    const query = q.trim().toLowerCase()
    return all.filter((item) => {
      if (fuente !== 'todas' && item.fuente !== fuente) return false
      if (categoria !== 'todas' && categoriaDe(item) !== categoria) return false
      if (tipo !== 'todos' && item.tipo !== tipo) return false
      if (estado === 'activas' && !item.activa) return false
      if (estado === 'inactivas' && item.activa) return false
      if (query) {
        const hay = `${item.nombre} ${item.descripcion} ${item.descripcionEs ?? ''}`.toLowerCase()
        if (!hay.includes(query)) return false
      }
      return true
    })
  }, [data?.items, q, fuente, categoria, tipo, estado])

  const conteos = useMemo(() => {
    const all = data?.items ?? []
    return {
      todas: all.length,
      ...Object.fromEntries(CATEGORIAS.map(({ id }) => [id, all.filter((item) => categoriaDe(item) === id).length])),
    } as Record<Categoria, number>
  }, [data?.items])

  const grupos = useMemo(() => CATEGORIAS.map(({ id, label }) => {
    const groupItems = items.filter((item) => categoriaDe(item) === id)
    return {
      id,
      label,
      items: groupItems,
      tokens: groupItems.filter((item) => item.activa).reduce((total, item) => total + item.tokens, 0),
    }
  }).filter((grupo) => grupo.items.length > 0), [items])

  const activas = data?.items.filter(i => i.activa).length ?? 0
  const totalTokens = data?.totalActivosTokens ?? 0

  return (
    <div>
      <PageHeader
        title="Skills"
        description="Activa o desactiva skills, agentes y comandos de Claude Code para controlar el contexto."
        divider={false}
        actions={(
          <Button variant="outline" onClick={() => syncEcc.mutate()} disabled={syncEcc.isPending}>
            {syncEcc.isPending ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            Traer/actualizar Lab
          </Button>
        )}
      />

      <div className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            Activas: <span className="font-medium text-foreground">{activas}</span> · ~{totalTokens} tokens por sesión
            {data?.ecc.commit ? <span className="ml-2 text-xs">Lab {data.ecc.commit}</span> : null}
            {data && !data.ecc.instalado ? (
              <span className="ml-2 text-xs"><Loader2 className="mr-1 inline size-3 animate-spin" />Trayendo las skills del Lab…</span>
            ) : null}
          </p>
          <p className="text-xs text-muted-foreground">Los cambios se aplican al abrir una nueva sesión de Claude Code.</p>
        </div>

        <div className="grid gap-2 md:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar skill, agente o comando" className="pl-8" />
          </div>
          <Select value={fuente} onValueChange={(v) => setFuente((v ?? 'todas') as 'todas' | SkillSource)}>
            <SelectTrigger><SelectValue>{(v: string) => FUENTE_FILTRO_LABEL[v as 'todas' | SkillSource] ?? 'Fuente'}</SelectValue></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">{FUENTE_FILTRO_LABEL.todas}</SelectItem>
              <SelectItem value="ecc">{FUENTE_FILTRO_LABEL.ecc}</SelectItem>
              <SelectItem value="orquestador">{FUENTE_FILTRO_LABEL.orquestador}</SelectItem>
              <SelectItem value="propia">{FUENTE_FILTRO_LABEL.propia}</SelectItem>
            </SelectContent>
          </Select>
          <Select value={tipo} onValueChange={(v) => setTipo((v ?? 'todos') as 'todos' | SkillType)}>
            <SelectTrigger><SelectValue>{(v: string) => TIPO_LABEL[v as 'todos' | SkillType] ?? 'Tipo'}</SelectValue></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos los tipos</SelectItem>
              <SelectItem value="skill">Skills</SelectItem>
              <SelectItem value="agente">Agentes</SelectItem>
              <SelectItem value="comando">Comandos</SelectItem>
            </SelectContent>
          </Select>
          <Select value={estado} onValueChange={(v) => setEstado((v ?? 'todas') as 'todas' | 'activas' | 'inactivas')}>
            <SelectTrigger><SelectValue>{(v: string) => ({ todas: 'Todas', activas: 'Activas', inactivas: 'Inactivas' } as any)[v] ?? 'Estado'}</SelectValue></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              <SelectItem value="activas">Activas</SelectItem>
              <SelectItem value="inactivas">Inactivas</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            key="todas"
            variant={categoria === 'todas' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setCategoria('todas')}
          >
            {`Todas (${conteos.todas})`}
          </Button>
          {CATEGORIAS.map(({ id }) => (
            <Button
              key={id}
              variant={categoria === id ? 'default' : 'outline'}
              size="sm"
              onClick={() => setCategoria(id)}
            >
              {`${CATEGORIA_LABEL[id]} (${conteos[id]})`}
            </Button>
          ))}
        </div>

        {isLoading ? (
          <p className="text-sm text-muted-foreground">Cargando…</p>
        ) : (
          <div className="rounded-xl border divide-y">
            {items.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">No hay elementos que coincidan con los filtros.</p>
            ) : grupos.map((grupo) => (
              <Fragment key={grupo.id}>
                <div className="bg-muted/40 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {`${grupo.label} (${grupo.items.length} · ~${grupo.tokens} tokens activos)`}
                </div>
                {grupo.items.map((item) => {
                  const busy = toggle.isPending && toggle.variables?.nombre === item.nombre && toggle.variables?.tipo === item.tipo
                  return (
                    <div key={`${item.tipo}:${item.nombre}`} className="flex items-start gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-2">
                            <span
                              className={`size-2 shrink-0 rounded-full ${item.activa ? 'bg-emerald-500' : 'bg-orange-500'}`}
                              title={item.activa ? 'Activa' : 'Desactivada'}
                            />
                            <span className="font-medium text-sm">{item.nombre}</span>
                          </span>
                          {item.tipo === 'comando' ? (
                            <code className="font-mono text-xs text-muted-foreground">{item.uso ?? `/${item.nombre}`}</code>
                          ) : null}
                          <Badge variant={fuenteVariant(item.fuente)}>{FUENTE_LABEL[item.fuente]}</Badge>
                          <Badge variant="outline">{TIPO_BADGE[item.tipo]}</Badge>
                          <span className="text-xs text-muted-foreground">~{item.tokens} tokens</span>
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground line-clamp-2">{item.descripcionEs || item.descripcion || 'Sin descripción'}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 pt-1" title={item.protegida ? 'Necesaria para el orquestador' : undefined}>
                        {busy ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : null}
                        <Switch
                          checked={item.activa}
                          disabled={item.protegida || busy}
                          onCheckedChange={(checked) => toggle.mutate({ tipo: item.tipo, nombre: item.nombre, activa: checked })}
                          aria-label={`Activar ${item.nombre}`}
                        />
                      </div>
                    </div>
                  )
                })}
              </Fragment>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
