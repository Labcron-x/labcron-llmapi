import { useMemo, useState } from 'react'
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
  ecc: 'ECC',
  orquestador: 'Orquestador',
  propia: 'Propia',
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
  const [tipo, setTipo] = useState<'todos' | SkillType>('todos')
  const [estado, setEstado] = useState<'todas' | 'activas' | 'inactivas'>('todas')

  const { data, isLoading } = useQuery<SkillsResponse>({
    queryKey: ['skills'],
    queryFn: () => apiFetch('/api/skills'),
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
      toast.success(res.ecc.commit ? `ECC actualizado (${res.ecc.commit})` : 'ECC actualizado')
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const items = useMemo(() => {
    const all = data?.items ?? []
    const query = q.trim().toLowerCase()
    return all.filter((item) => {
      if (fuente !== 'todas' && item.fuente !== fuente) return false
      if (tipo !== 'todos' && item.tipo !== tipo) return false
      if (estado === 'activas' && !item.activa) return false
      if (estado === 'inactivas' && item.activa) return false
      if (query) {
        const hay = `${item.nombre} ${item.descripcion}`.toLowerCase()
        if (!hay.includes(query)) return false
      }
      return true
    })
  }, [data?.items, q, fuente, tipo, estado])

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
            Traer/actualizar ECC
          </Button>
        )}
      />

      <div className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            Activas: <span className="font-medium text-foreground">{activas}</span> · ~{totalTokens} tokens por sesión
            {data?.ecc.commit ? <span className="ml-2 text-xs">ECC {data.ecc.commit}</span> : null}
          </p>
          <p className="text-xs text-muted-foreground">Los cambios se aplican al abrir una nueva sesión de Claude Code.</p>
        </div>

        <div className="grid gap-2 md:grid-cols-[1fr_180px_160px_160px]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar skill, agente o comando" className="pl-8" />
          </div>
          <Select value={fuente} onValueChange={(v) => setFuente((v ?? 'todas') as any)}>
            <SelectTrigger><SelectValue>{(v: string) => ({ todas: 'Todas las fuentes', ecc: 'ECC', orquestador: 'Orquestador', propia: 'Propias' } as any)[v] ?? 'Fuente'}</SelectValue></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas las fuentes</SelectItem>
              <SelectItem value="ecc">ECC</SelectItem>
              <SelectItem value="orquestador">Orquestador</SelectItem>
              <SelectItem value="propia">Propias</SelectItem>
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
          <Select value={estado} onValueChange={(v) => setEstado((v ?? 'todas') as any)}>
            <SelectTrigger><SelectValue>{(v: string) => ({ todas: 'Todas', activas: 'Activas', inactivas: 'Inactivas' } as any)[v] ?? 'Estado'}</SelectValue></SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              <SelectItem value="activas">Activas</SelectItem>
              <SelectItem value="inactivas">Inactivas</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {isLoading ? (
          <p className="text-sm text-muted-foreground">Cargando…</p>
        ) : (
          <div className="rounded-xl border divide-y">
            {items.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">No hay elementos que coincidan con los filtros.</p>
            ) : items.map((item) => {
              const busy = toggle.isPending && toggle.variables?.nombre === item.nombre && toggle.variables?.tipo === item.tipo
              return (
                <div key={`${item.tipo}:${item.nombre}`} className="flex items-start gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-sm">{item.nombre}</span>
                      {item.tipo === 'comando' ? (
                        <code className="font-mono text-xs text-muted-foreground">{item.uso ?? `/${item.nombre}`}</code>
                      ) : null}
                      <Badge variant={fuenteVariant(item.fuente)}>{FUENTE_LABEL[item.fuente]}</Badge>
                      <Badge variant="outline">{TIPO_BADGE[item.tipo]}</Badge>
                      <span className="text-xs text-muted-foreground">~{item.tokens} tokens</span>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground line-clamp-2">{item.descripcion || 'Sin descripción'}</p>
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
          </div>
        )}
      </div>
    </div>
  )
}
