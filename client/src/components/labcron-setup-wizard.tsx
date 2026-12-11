import { Fragment, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Check, Copy, ExternalLink, Loader2, Pencil, Trash2 } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { apiFetch } from '@/lib/api'
import { copyText } from '@/lib/clipboard'
import { toast } from '@/lib/toast'
import { Button, buttonVariants } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { LISTED_PLATFORMS } from '@/components/keys/shared'
import { ConfirmarBorrarKey } from '@/components/keys/confirmar-borrar-key'
import { ModelosPagados } from '@/components/modelos-pagados'
import { invalidateSearchQueries, SEARCH_PLATFORMS } from '@/lib/search'

// Asistente de configuración de Labcron: guía paso a paso al entrar a Modelos hasta que se termina.
// Muestra una sola decisión por pantalla y deja el resto en los valores predeterminados; al terminar
// (o con "Saltar"), la página muestra el panel completo. Se puede volver a abrir desde el panel.
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const DONE_KEY = 'labcron.setup.completed'
const STEP_KEY = 'labcron.setup.step'

export function setupCompleted(): boolean {
  try { return localStorage.getItem(DONE_KEY) === '1' } catch { return false }
}
export function setSetupCompleted(done: boolean) {
  try { if (done) localStorage.setItem(DONE_KEY, '1'); else localStorage.removeItem(DONE_KEY); localStorage.removeItem(STEP_KEY) } catch { /* ignore */ }
}
export function reabrirAsistente() {
  try { localStorage.removeItem(DONE_KEY); localStorage.setItem(STEP_KEY, '1') } catch { /* ignore */ }
}

type Proveedor = { nombre: string; url: string; para: string; nota?: string; platform: string; pasos: string }
const CUSTOM_PAGADOS: Record<string, { baseUrl: string; label: string }> = {
  openai: { baseUrl: 'https://api.openai.com/v1', label: 'ChatGPT' },
  anthropic: { baseUrl: 'https://api.anthropic.com/v1', label: 'Claude' },
  deepseek: { baseUrl: 'https://api.deepseek.com/v1', label: 'DeepSeek' },
  xai: { baseUrl: 'https://api.x.ai/v1', label: 'Grok' },
  moonshot: { baseUrl: 'https://api.moonshot.ai/v1', label: 'Kimi' },
}
const NOTA_PAGO = 'De pago: se cobra por uso en la web del proveedor.'
const PASOS_PAGO = 'Inicia sesión o crea tu cuenta → crea una API key → copia la key.'
const PAGADOS: Proveedor[] = [
  { nombre: 'ChatGPT (OpenAI)', url: 'https://platform.openai.com/api-keys', para: 'GPT, el más usado', platform: 'openai',
    pasos: 'Inicia sesión o crea tu cuenta → “Create new secret key” → copia la key (empieza con sk-).',
    nota: 'De pago: la API se cobra aparte de la suscripción ChatGPT Plus.' },
  { nombre: 'Claude (Anthropic)', url: 'https://console.anthropic.com/settings/keys', para: 'razonamiento y código', platform: 'anthropic',
    pasos: PASOS_PAGO, nota: NOTA_PAGO },
  { nombre: 'DeepSeek', url: 'https://platform.deepseek.com/api_keys', para: 'barato, código', platform: 'deepseek',
    pasos: PASOS_PAGO, nota: NOTA_PAGO },
  { nombre: 'Grok (xAI)', url: 'https://console.x.ai', para: 'Grok, contexto largo', platform: 'xai',
    pasos: PASOS_PAGO, nota: NOTA_PAGO },
  { nombre: 'Kimi (Moonshot)', url: 'https://platform.moonshot.ai/console/api-keys', para: 'contexto largo, agentes', platform: 'moonshot',
    pasos: PASOS_PAGO, nota: NOTA_PAGO },
]

const FICHAS_FREE: Proveedor[] = [
  { nombre: 'OpenRouter', url: 'https://openrouter.ai/settings/keys', para: 'decenas de modelos :free', platform: 'openrouter',
    pasos: 'Sign up o Sign in → “Create Key” → copia la key (empieza con sk-or-).' },
  { nombre: 'Mistral', url: 'https://console.mistral.ai/api-keys', para: 'código (Codestral)', platform: 'mistral',
    pasos: 'Inicia sesión o crea tu cuenta → “New key” → ponle nombre → copia la key (solo se muestra una vez).' },
  { nombre: 'NVIDIA', url: 'https://build.nvidia.com/meta/llama-3_1-8b-instruct', para: 'modelos abiertos', platform: 'nvidia',
    pasos: 'En la página del modelo pulsa “Get API Key” → escribe tu correo → “Next” → crea tu cuenta → “Copy Key”.' },
  { nombre: 'Gemini (Google AI Studio)', url: 'https://aistudio.google.com/apikey', para: 'gratis · textos largos e imágenes', platform: 'google',
    pasos: 'Entra con tu cuenta de Google → “Create API key” → copia la key.' },
  { nombre: 'Groq', url: 'https://console.groq.com/keys', para: 'muy rápido, código', platform: 'groq',
    pasos: 'Inicia sesión o crea tu cuenta → “Create API Key” → copia la key. Si dice “Access denied”, tu red está bloqueada: usa otro.' },
]
// Proveedores cuya credencial son dos datos unidos con ":" (el router los separa).
type DosCampos = { primero: string; patron1?: RegExp; segundo: string; patron2?: RegExp }
const DOS_CAMPOS: Record<string, DosCampos> = {
  jamai: { primero: 'ID del proyecto (proj_…)', patron1: /^proj_[A-Za-z0-9_-]+$/, segundo: 'Personal Access Token (jamai_pat_…)', patron2: /^jamai_pat_[A-Za-z0-9_-]+$/ },
  cloudflare: { primero: 'Account ID (32 caracteres)', patron1: /^[a-f0-9]{32}$/i, segundo: 'API Token de Workers AI' },
}
const PASOS_ESPECIALES: Record<string, string> = {
  cloudflare: 'Entra a dash.cloudflare.com → copia tu Account ID (barra lateral) → My Profile → API Tokens → “Create Token” con permiso Workers AI → pega los dos aquí.',
  jamai: 'Crea tu cuenta → crea o abre un proyecto y copia su ID (empieza con proj_) → en tu perfil, “Personal Access Tokens” → crea uno (jamai_pat_…) → pega los dos aquí.',
}
// Retirados del asistente por pedido de Labcron: su key es difícil de conseguir o daba problemas. El router
// los sigue soportando (quien ya los tenga configurados no pierde nada); solo no se ofrecen aquí.
const RETIRADOS = new Set(['silvr', 'zro', 'kiosapi', 'iteracompute', 'llmtr', 'novai', 'typecast', 'cartesia', 'freeinference', 'freemodel',
  'logfare', 'radeon', 'llm7', 'huggingface', 'reka', 'nara', 'llmkiwi', 'modelscope', 'qianfan', 'volcengine', 'longcat', 'xfyun'])
const PROVEEDORES_FREE: Proveedor[] = [...FICHAS_FREE, ...LISTED_PLATFORMS
  .filter(pl => !pl.keyless && pl.value !== 'cerebras' && !Object.hasOwn(CUSTOM_PAGADOS, pl.value) && !FICHAS_FREE.some(p => p.platform === pl.value)
    && !RETIRADOS.has(pl.value) && !(SEARCH_PLATFORMS as readonly string[]).includes(pl.value) && !/decision|jev/i.test(pl.label)
    // Solo voz, transcripción, embeddings o imágenes: no sirven para chat ni para los agentes.
    && !(/transcri|tts|speech|embedding|clip|image \+ tts/i.test(pl.label) && !/chat/i.test(pl.label)))
  .map(pl => {
    const m = pl.label.match(/^(.*?)\s*\((.*)\)\s*$/)
    return { nombre: m ? m[1]! : pl.label, para: m ? m[2]! : 'plan gratis', url: pl.url, platform: pl.value,
      pasos: PASOS_ESPECIALES[pl.value] ?? 'Crea tu cuenta en su web → genera una API key → pégala aquí con Pegar key.' }
  })]
const FREE_VISIBLES = 8

const PASOS = ['Bienvenida', 'Proveedores', 'Estrategia', 'Tu clave', 'Probar', 'Listo'] as const

// Estrategias que se ofrecen en el paso 2, en este orden. `tKey` es el sufijo de i18n bajo `strategies.*`
// (nombre) y `strategies.*Blurb` (descripción), igual que en el panel completo (allí `priority` es `manual`).
// `priority` (Por perfil) se muestra como "Por perfil (Ranking)" cuando el perfil activo es Default.
const ESTRATEGIAS: { key: string; tKey: string; recommended?: boolean }[] = [
  { key: 'priority', tKey: 'manual', recommended: true },
  { key: 'labcron', tKey: 'labcron', recommended: true },
  { key: 'smartest', tKey: 'smartest' },
  { key: 'fastest', tKey: 'fastest' },
  { key: 'balanced', tKey: 'balanced' },
  { key: 'reliable', tKey: 'reliable' },
]
// Estrategias del panel completo que necesitan configuración extra: no van como botón en el asistente.
const ESTRATEGIAS_AVANZADAS: { key: string; tKey: string }[] = [
  { key: 'custom', tKey: 'custom' },
  { key: 'decision', tKey: 'decision' },
]
const TKEY_ESTRATEGIA: Record<string, string> = Object.fromEntries(
  [...ESTRATEGIAS, ...ESTRATEGIAS_AVANZADAS].map(s => [s.key, s.tKey]),
)

type Key = { id?: number; keyless?: boolean; platform?: string; label?: string; maskedKey?: string; status?: string; enabled?: boolean; lastHealthError?: string | null; autoHealthCheck?: boolean; account?: string | null }
type Routing = { strategy?: string }

function CopyBox({ value, label, display }: { value: string; label: string; display?: string }) {
  const [ok, setOk] = useState(false)
  return (
    <div className="flex items-stretch gap-2 rounded-xl border bg-muted/40 p-1.5">
      <code className="min-w-0 flex-1 break-all whitespace-pre-wrap px-2 py-1.5 font-mono text-xs leading-6">{display ?? value}</code>
      <Button
        size="sm"
        variant="outline"
        onClick={() => void copyText(value).then(r => {
          if (!r) { toast.error('No se pudo copiar: selecciona el texto y cópialo a mano.'); return }
          setOk(true); toast.success(label); setTimeout(() => setOk(false), 1500)
        })}
      >
        {ok ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        {ok ? 'Copiado' : 'Copiar'}
      </Button>
    </div>
  )
}

// Luz de estado por proveedor: verde funciona, naranja falta o se está comprobando, rojo error o límite.
type Estado = { color: 'verde' | 'naranja' | 'rojo'; texto: string }
export type AnaliticaPlataforma = {
  providerId: string
  requests: number
  successRate: number
  avgTokensPerSecond: number | null
  avgLatencyMs: number
}

function keysDeProveedor(reales: Key[], platform: string): Key[] {
  const custom = CUSTOM_PAGADOS[platform]
  return reales.filter(k => custom ? (k.platform === 'custom' && k.label === custom.label) : k.platform === platform)
}

function providerIdDe(platform: string): string {
  const custom = CUSTOM_PAGADOS[platform]
  return custom ? `custom:${custom.baseUrl.replace(/\/+$/, '')}` : platform
}

function capaRendimiento(estado: Estado, stat: AnaliticaPlataforma | undefined): number {
  const tieneDatos = !!stat && stat.requests >= 3
  if (estado.color === 'rojo' || (tieneDatos && stat.successRate < 50)) return 3
  if (tieneDatos && stat.successRate >= 50) return 0
  if (estado.color === 'verde') return 1
  return 2
}

// Ordena proveedores por rendimiento real (capas A-D) manteniendo el orden del catálogo en los empates.
export function ordenarPorRendimiento<T extends { platform: string }>(
  lista: readonly T[],
  keys: Key[] | undefined,
  analiticas: readonly AnaliticaPlataforma[] | undefined,
): T[] {
  const reales = (Array.isArray(keys) ? keys : []).filter(k => !k.keyless)
  const porId = new Map((Array.isArray(analiticas) ? analiticas : []).map(a => [a.providerId, a]))
  return lista
    .map((item, idx) => {
      const stat = porId.get(providerIdDe(item.platform))
      const estado = estadoProveedor(keysDeProveedor(reales, item.platform))
      return { item, idx, stat, capa: capaRendimiento(estado, stat) }
    })
    .sort((a, b) => {
      if (a.capa !== b.capa) return a.capa - b.capa
      if (a.capa === 0 && a.stat && b.stat) {
        if (b.stat.successRate !== a.stat.successRate) return b.stat.successRate - a.stat.successRate
        const tpsA = a.stat.avgTokensPerSecond
        const tpsB = b.stat.avgTokensPerSecond
        if (tpsA !== tpsB) {
          if (tpsA == null) return 1
          if (tpsB == null) return -1
          return tpsB - tpsA
        }
        if (a.stat.avgLatencyMs !== b.stat.avgLatencyMs) return a.stat.avgLatencyMs - b.stat.avgLatencyMs
      }
      return a.idx - b.idx
    })
    .map(x => x.item)
}

// Proveedores del asistente (incluidos todos los gratis) que aún no tienen ninguna key (para el contador del botón).
export function proveedoresSinKey(keys: Key[] | undefined): number {
  const reales = (Array.isArray(keys) ? keys : []).filter(k => !k.keyless)
  const todos = new Set([...PAGADOS, ...PROVEEDORES_FREE].map(p => p.platform))
  return [...todos].filter(pl => keysDeProveedor(reales, pl).length === 0).length
}

export function estadoProveedor(keys: Key[]): Estado {
  if (!keys.length) return { color: 'naranja', texto: 'Falta' }
  const enabledKeys = keys.filter(k => k.enabled !== false)
  if (enabledKeys.length === 0) return { color: 'naranja', texto: 'Apagado' }
  const st = enabledKeys.map(k => k.status ?? 'unknown')
  if (st.includes('healthy')) return { color: 'verde', texto: 'Conectado' }
  // Algunos proveedores (KiosAPI, etc.) no permiten comprobar la key sin gastar cuota: queda guardada y se
  // verifica con la primera petición real. No es "comprobando": no hay nada en curso.
  if (enabledKeys.some(k => (k.status ?? 'unknown') === 'unknown' && k.autoHealthCheck === false))
    return { color: 'naranja', texto: 'Guardada · se verifica al usarla' }
  if (st.includes('unknown')) return { color: 'naranja', texto: 'Comprobando…' }
  if (st.includes('rate_limited')) return { color: 'rojo', texto: 'Límite alcanzado' }
  if (st.includes('invalid')) return { color: 'rojo', texto: 'Key inválida' }
  return { color: 'rojo', texto: 'Error' }
}
const COLOR_LUZ = { verde: 'bg-emerald-500 shadow-[0_0_6px] shadow-emerald-500/70', naranja: 'bg-amber-500 shadow-[0_0_6px] shadow-amber-500/60', rojo: 'bg-red-500 shadow-[0_0_6px] shadow-red-500/70' }
// Explicación para el cliente cuando la luz está en rojo: qué pasó, qué hacer y el detalle técnico.
type Ayuda = { titulo: string; hacer: string; corto: string }
export function ayudaError(status: string | undefined, detalle: string | null | undefined, proveedor: string): Ayuda {
  const d = (detalle ?? '').toLowerCase()
  if (/access denied|forbidden|403|region|country|not available in your|unsupported_country|network settings/.test(d))
    return { corto: 'Bloqueado', titulo: 'El proveedor bloquea tu conexión', hacer: `${proveedor} no acepta conexiones desde tu red o país. Apaga el VPN o proxy y vuelve a probar, o usa otro proveedor.` }
  if (/account_id:api_token/.test(d))
    return { corto: 'Faltan datos', titulo: 'Falta el Account ID', hacer: 'Cloudflare necesita dos datos: tu Account ID y un API Token. Pulsa Pegar key y completa los dos campos.' }
  if (/project id \(proj_|project_id:pat/.test(d))
    return { corto: 'Falta el proyecto', titulo: 'Falta el ID del proyecto', hacer: 'JamAI necesita dos datos: el ID del proyecto (proj_…) y tu token (jamai_pat_…). Pulsa Pegar key y completa los dos campos.' }
  if (/insufficient_quota|billing|payment|credit|balance|402|exceeded your current quota/.test(d))
    return { corto: 'Sin saldo', titulo: 'Tu cuenta no tiene saldo', hacer: `La key es correcta, pero tu cuenta de ${proveedor} no tiene crédito. Agrega un método de pago o saldo en su web, o usa un proveedor gratis.` }
  if (status === 'rate_limited' || /429|rate limit|too many requests|quota/.test(d))
    return { corto: 'Cuota agotada', titulo: 'Se agotó la cuota por ahora', hacer: `Usaste el límite gratis de ${proveedor} por el momento. Se renueva solo (en minutos u horas). Mientras tanto Labcron usa los demás proveedores.` }
  if (status === 'invalid' || /401|invalid|unauthorized|incorrect api key|api key not valid|authentication/.test(d))
    return { corto: 'Key inválida', titulo: 'La key no es válida', hacer: `Revisa que copiaste la key completa, sin espacios al inicio o al final. Si sigue igual, crea una key nueva en ${proveedor} (Sacar key) y pégala otra vez.` }
  if (/timeout|timed out|econn|enotfound|fetch failed|network|socket/.test(d))
    return { corto: 'Sin conexión', titulo: 'No se pudo conectar con el proveedor', hacer: 'Revisa tu internet o el VPN. Puede ser una caída temporal del proveedor: vuelve a probar en unos minutos.' }
  return { corto: 'Error', titulo: 'El proveedor devolvió un error', hacer: `Vuelve a probar en unos minutos. Si sigue, crea una key nueva en ${proveedor} o usa otro proveedor.` }
}

function Luz({ estado }: { estado: Estado }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium" title={estado.texto}>
      <span aria-hidden="true" className={`inline-block size-2.5 rounded-full ${COLOR_LUZ[estado.color]} ${estado.texto === 'Comprobando…' ? 'animate-pulse' : ''}`} />
      {estado.texto}
    </span>
  )
}

function ErrorKey({ k, proveedor }: { k: Key; proveedor: string }) {
  const queryClient = useQueryClient()
  const probar = useMutation({
    mutationFn: () => apiFetch(`/api/health/check/${k.id}`, { method: 'POST' }),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['keys'] }),
  })
  const a = ayudaError(k.status, k.lastHealthError, proveedor)
  return (
    <div role="alert" className="mt-1 w-full rounded-lg border border-red-500/40 bg-red-500/5 px-3 py-2 text-left text-xs">
      <div className="font-semibold text-red-600 dark:text-red-400">{a.titulo}</div>
      <div className="mt-0.5 text-foreground/90">{a.hacer}</div>
      {k.lastHealthError && (
        <div className="mt-1 break-all font-mono text-[11px] text-muted-foreground">Detalle: {k.lastHealthError.slice(0, 180)}</div>
      )}
      {k.id && (
        <Button size="sm" variant="outline" className="mt-2" disabled={probar.isPending} onClick={() => probar.mutate()}>
          {probar.isPending && <Loader2 className="size-3.5 animate-spin" />} Volver a probar
        </Button>
      )}
    </div>
  )
}

function estadoKey(k: Key): { dot: string; texto: string } {
  if (k.enabled === false) return { dot: 'bg-zinc-400', texto: 'Deshabilitada' }
  switch (k.status) {
    case 'healthy': return { dot: 'bg-emerald-500', texto: 'Correcta' }
    case 'invalid': return { dot: 'bg-red-500', texto: 'Inválida' }
    case 'error': return { dot: 'bg-red-500', texto: 'Error' }
    case 'rate_limited': return { dot: 'bg-amber-500', texto: 'Límite alcanzado' }
    default: return { dot: 'bg-zinc-400', texto: 'Sin comprobar' }
  }
}

// Pegar la key de un proveedor sin salir del asistente. Los de pago personalizados se guardan como endpoint custom.
function PegarKey({ p, existentes = 0, onGuardada }: { p: Proveedor; existentes?: number; onGuardada?: () => void }) {
  const tiene = existentes > 0
  const queryClient = useQueryClient()
  const [abierto, setAbierto] = useState(false)
  const [key, setKey] = useState('')
  const [cuenta, setCuenta] = useState('')
  const custom = CUSTOM_PAGADOS[p.platform]
  const dos = DOS_CAMPOS[p.platform]
  const [proyecto, setProyecto] = useState('')
  const [errorGuardar, setErrorGuardar] = useState<{ texto: string; detalle?: string } | null>(null)
  const guardar = useMutation({
    mutationFn: async () => {
      setErrorGuardar(null)
      const accountTrim = cuenta.trim()
      const res = await (custom
        ? apiFetch<{ keyId?: number }>('/api/keys/custom', {
            method: 'POST',
            body: JSON.stringify({ baseUrl: custom.baseUrl, apiKey: key.trim(), label: custom.label, ...(accountTrim ? { account: accountTrim } : {}) }),
          })
        : apiFetch<{ id?: number }>('/api/keys', { method: 'POST', body: JSON.stringify({
            platform: p.platform,
            key: dos ? `${proyecto.trim()}:${key.trim()}` : key.trim(),
            ...(accountTrim ? { account: accountTrim } : {})
          }) }))
      // Comprobar la key ya mismo, para que la luz pase a verde o rojo sin esperar la revisión periódica.
      const id = (res as { id?: number; keyId?: number })?.id ?? (res as { keyId?: number })?.keyId
      let checkStatus: string | undefined
      if (id) {
        try {
          const checkRes = await apiFetch<{ keyId?: number; status?: string }>(`/api/health/check/${id}`, { method: 'POST' })
          checkStatus = checkRes?.status
        } catch {
          checkStatus = undefined
        }
      }
      return checkStatus
    },
    onSuccess: (checkStatus) => {
      onGuardada?.()
      void queryClient.invalidateQueries({ queryKey: ['keys'] })
      if (checkStatus === 'healthy') {
        toast.success(`${p.nombre}: key verificada`)
      } else if (checkStatus === 'invalid') {
        toast.error(`${p.nombre} rechazó la key. Revisa que esté bien copiada.`)
      } else {
        toast.info(`${p.nombre}: key guardada, todavía sin verificar`)
      }
      setKey(''); setProyecto(''); setCuenta(''); setErrorGuardar(null); setAbierto(false)
    },
    onError: (e: unknown) => {
      const status = (e as { status?: number } | null)?.status
      const msg = e instanceof Error ? e.message : String(e)
      if (status === 409 || /\b409\b|already has that key/i.test(msg)) {
        setErrorGuardar({ texto: `Esa key ya está guardada en ${p.nombre}.`, detalle: custom ? msg : undefined })
        return
      }
      if (custom) {
        const a = ayudaError('error', msg, custom.label)
        setErrorGuardar({ texto: `${a.titulo}. ${a.hacer}`, detalle: msg })
        return
      }
      toast.error(`No se pudo guardar: ${msg}`)
    },
  })
  if (!abierto) {
    return <Button size="sm" variant="outline" onClick={() => { setErrorGuardar(null); setAbierto(true) }}>{tiene ? 'Añadir otra key' : 'Pegar key'}</Button>
  }
  const faltaKey = key.trim().length < 8
  const malProyecto = !!dos && (proyecto.trim() === '' || (dos.patron1 ? !dos.patron1.test(proyecto.trim()) : false))
  const malPat = !!dos && !faltaKey && (dos.patron2 ? !dos.patron2.test(key.trim()) : false)
  const listo = !faltaKey && !malProyecto && !malPat
  const motivo = dos && malProyecto ? `Revisa el campo: ${dos.primero}.`
    : faltaKey ? (dos ? `Pega: ${dos.segundo}.` : 'Pega la key completa.')
    : malPat && dos ? `Revisa el campo: ${dos.segundo}.` : ''
  const avisoSuma = `Nueva key para ${p.nombre}. Se suma ${existentes === 1 ? 'a la que ya tienes' : `a las ${existentes} que ya tienes`}; no reemplaza ninguna.`
  return (
    <form
      className="mt-2 flex w-full flex-col gap-2"
      onSubmit={e => { e.preventDefault(); if (listo) guardar.mutate() }}
    >
      {tiene && (
        <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 px-2.5 py-1.5 text-xs text-foreground/90">
          {avisoSuma}
        </div>
      )}
      {dos && (
        <input
          autoComplete="off" autoFocus value={proyecto} onChange={e => setProyecto(e.target.value)}
          placeholder={dos.primero} aria-label={`${dos.primero} de ${p.nombre}`}
          className="w-full rounded-lg border bg-background px-3 py-1.5 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        />
      )}
      <input
        type="password" autoComplete="off" autoFocus={!dos} value={key} onChange={e => { setKey(e.target.value); if (errorGuardar) setErrorGuardar(null) }}
        placeholder={p.platform === 'openai' ? 'sk-...' : dos ? dos.segundo : `Pega aquí tu key de ${p.nombre}`}
        aria-label={`Key de ${p.nombre}`}
        className="w-full rounded-lg border bg-background px-3 py-1.5 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      />
      <input
        type="text" maxLength={120} value={cuenta} onChange={e => setCuenta(e.target.value)}
        aria-label="Cuenta (opcional)"
        placeholder="Cuenta: correo o usuario (opcional)"
        className="w-full rounded-lg border bg-background px-3 py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      />
      {custom && <p className="text-xs text-muted-foreground">Al guardar se verifica la key. Después eliges los modelos que quieres usar.</p>}
      {errorGuardar && (
        <div role="alert" className="text-xs text-red-600 dark:text-red-400">
          {errorGuardar.texto}
          {errorGuardar.detalle && (
            <div className="mt-1 break-all font-mono text-[11px] text-muted-foreground">Detalle: {errorGuardar.detalle.slice(0, 180)}</div>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {motivo && <span className="mr-auto text-xs text-amber-600 dark:text-amber-400">{motivo}</span>}
        <Button type="button" size="sm" variant="ghost" onClick={() => { setErrorGuardar(null); setAbierto(false) }}>Cancelar</Button>
        <Button type="submit" size="sm" disabled={!listo || guardar.isPending}>
          {guardar.isPending && <Loader2 className="size-3.5 animate-spin" />} {tiene ? 'Añadir key' : 'Guardar'}
        </Button>
      </div>
    </form>
  )
}

// Lista de proveedores del paso a paso (Cómo · Sacar key · Pegar key · luz de estado). La usan el asistente
// de bienvenida y el diálogo "Añadir clave" de /keys, para que las dos pantallas se vean y funcionen igual.
export function ProveedoresPasoAPaso({ keys }: { keys: Key[] | undefined }) {
  const queryClient = useQueryClient()
  const reales = (Array.isArray(keys) ? keys : []).filter(k => !k.keyless)
  const [verPagados, setVerPagados] = useState(false)
  const [verTodosFree, setVerTodosFree] = useState(false)
  const [filtroFree, setFiltroFree] = useState('')
  const [recienGuardado, setRecienGuardado] = useState<string | null>(null)
  const [keyABorrar, setKeyABorrar] = useState<{ id: number; maskedKey: string; proveedor: string } | null>(null)
  const borrarKey = useMutation({
    mutationFn: ({ id }: { id: number; proveedor: string }) => apiFetch(`/api/keys/${id}`, { method: 'DELETE' }),
    onSuccess: (_data, { proveedor }) => {
      queryClient.invalidateQueries({ queryKey: ['keys'] })
      invalidateSearchQueries(queryClient)
      queryClient.invalidateQueries({ queryKey: ['health'] })
      queryClient.invalidateQueries({ queryKey: ['fallback'] })
      queryClient.invalidateQueries({ queryKey: ['keys-providers'] })
      toast.success(`${proveedor}: key borrada`)
      setKeyABorrar(null)
    },
  })
  const setKeyEnabled = useMutation({
    mutationFn: (vars: { id: number; enabled: boolean; proveedor: string }) =>
      apiFetch(`/api/keys/${vars.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: vars.enabled }) }),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ['keys'] })
      invalidateSearchQueries(queryClient)
      queryClient.invalidateQueries({ queryKey: ['health'] })
      queryClient.invalidateQueries({ queryKey: ['fallback'] })
      queryClient.invalidateQueries({ queryKey: ['keys-providers'] })
      queryClient.invalidateQueries({ queryKey: ['models'] })
      toast.success(`${vars.proveedor}: key ${vars.enabled ? 'encendida' : 'apagada'}`)
    },
  })
  const analiticasQuery = useQuery<AnaliticaPlataforma[]>({
    queryKey: ['analytics', 'by-platform', '7d'],
    queryFn: () => apiFetch('/api/analytics/by-platform?range=7d'),
  })
  const [editingKeyId, setEditingKeyId] = useState<number | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const editKey = useMutation({
    mutationFn: (vars: { id: number; account: string; proveedor: string }) =>
      apiFetch(`/api/keys/${vars.id}`, { method: 'PATCH', body: JSON.stringify({ account: vars.account }) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['keys'] })
      invalidateSearchQueries(queryClient)
      queryClient.invalidateQueries({ queryKey: ['health'] })
      queryClient.invalidateQueries({ queryKey: ['fallback'] })
      queryClient.invalidateQueries({ queryKey: ['keys-providers'] })
      toast.success('Cuenta guardada')
      setEditingKeyId(null)
      setEditingValue('')
    },
  })
  // El orden se congela una vez cuando llegan keys y analíticas (o falla la consulta) para evitar saltos al pegar keys.
  const [ordenFijo, setOrdenFijo] = useState<{ free: string[]; pagados: string[] } | null>(null)
  const listoParaOrden = keys !== undefined && !analiticasQuery.isPending
  if (listoParaOrden && ordenFijo === null) {
    setOrdenFijo({
      free: ordenarPorRendimiento(PROVEEDORES_FREE, keys, analiticasQuery.data).map(p => p.platform),
      pagados: ordenarPorRendimiento(PAGADOS, keys, analiticasQuery.data).map(p => p.platform),
    })
  }

  const mapFree = new Map(PROVEEDORES_FREE.map(p => [p.platform, p]))
  const mapPagados = new Map(PAGADOS.map(p => [p.platform, p]))
  const freeOrdenados = ordenFijo ? ordenFijo.free.map(pl => mapFree.get(pl)!).filter(Boolean) : PROVEEDORES_FREE
  const pagadosOrdenados = ordenFijo ? ordenFijo.pagados.map(pl => mapPagados.get(pl)!).filter(Boolean) : PAGADOS

  const top10Base = freeOrdenados.slice(0, 10)
  const restoBase = freeOrdenados.slice(10)
  const coincide = (p: Proveedor) => !filtroFree || `${p.nombre} ${p.para}`.toLowerCase().includes(filtroFree.toLowerCase())
  const top10Items = top10Base.filter(coincide)
  const restoFiltrados = restoBase.filter(coincide)
  const restoItems = !verTodosFree && !filtroFree ? restoFiltrados.slice(0, FREE_VISIBLES) : restoFiltrados

  const analiticasPorId = new Map((Array.isArray(analiticasQuery.data) ? analiticasQuery.data : []).map(a => [a.providerId, a]))
  const keysDe = (pl: string) => keysDeProveedor(reales, pl)

  function renderTabla(items: Proveedor[]) {
    return (
      <table className="w-full text-sm">
        <tbody>
          {items.map(p => {
            const ks = keysDe(p.platform)
            const custom = CUSTOM_PAGADOS[p.platform]
            const keyActiva = ks.find(k => k.id != null && k.enabled !== false && k.status !== 'invalid')
            const estado = estadoProveedor(ks)
            const stat = analiticasPorId.get(providerIdDe(p.platform))
            const metrica = capaRendimiento(estado, stat) === 0 && stat
              ? `${Math.round(stat.successRate)} % éxito${stat.avgTokensPerSecond != null ? ` · ${Math.round(stat.avgTokensPerSecond)} tok/s` : ''}`
              : null
            const mala = estado.color === 'rojo' ? ks.find(k => ['invalid', 'error', 'rate_limited'].includes(k.status ?? '')) : undefined
            const malas = estado.color === 'rojo' ? ks.filter(k => ['invalid', 'error', 'rate_limited'].includes(k.status ?? '')) : []
            const sinCheck = estado.texto.startsWith('Guardada')
            return (
              <Fragment key={p.platform}>
                <tr className="border-t align-top">
                  <td className="px-3 py-2 font-medium">
                    {p.nombre}
                    {p.nota && <div className="mt-0.5 text-xs font-normal text-muted-foreground">{p.nota}</div>}
                    <div className="mt-1 text-xs font-normal text-muted-foreground"><span className="font-medium text-foreground/80">Cómo: </span>{p.pasos}</div>
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">
                    <div>{p.para}</div>
                    {metrica && <div className="mt-0.5 text-xs tabular-nums text-muted-foreground/80">{metrica}</div>}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <a href={p.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 whitespace-nowrap text-xs underline underline-offset-2">
                        Sacar key <ExternalLink className="size-3" />
                      </a>
                      <Luz estado={mala ? { color: 'rojo', texto: ayudaError(mala.status, mala.lastHealthError, p.nombre).corto } : estado} />
                    </div>
                  </td>
                </tr>
                <tr className="align-top">
                  <td colSpan={3} className="px-3 pb-2">
                    {ks.length > 0 && (
                      <ul className="mb-2 space-y-1">
                        {ks.map((k, idx) => {
                          const st = estadoKey(k)
                          const etiqueta = k.label?.trim()
                          const nombreBase = p.nombre.replace(/ \(.*\)$/, '')
                          const primerTermino = p.nombre.split(/\s+/)[0] ?? ''
                          const eq = etiqueta ? norm(etiqueta) : ''
                          const mostrarEtiqueta = !!etiqueta && ![p.nombre, nombreBase, p.platform, primerTermino].some(v => norm(v) === eq)
                          const isEditing = editingKeyId === k.id
                            return (
                            <li key={k.id ?? `${p.platform}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-2.5 py-1 text-xs">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="truncate font-mono text-foreground">{k.maskedKey ?? '••••'}</span>
                                {mostrarEtiqueta && <span className="truncate text-muted-foreground">{etiqueta}</span>}
                                {k.account && <span className="truncate text-foreground/80">- {k.account}</span>}
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                {k.id != null && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    className="text-muted-foreground hover:text-destructive"
                                    aria-label={k.account ? 'Editar cuenta' : 'Agregar cuenta'}
                                    onClick={() => { setEditingKeyId(k.id!); setEditingValue(k.account ?? '') }}
                                  >
                                    <Pencil className="size-3" />
                                  </Button>
                                )}
                                <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-muted-foreground">
                                  {k.id != null && (
                                    <Switch
                                      size="sm"
                                      checked={k.enabled !== false}
                                      onCheckedChange={(checked) => setKeyEnabled.mutate({ id: k.id!, enabled: checked, proveedor: p.nombre })}
                                      disabled={setKeyEnabled.isPending && setKeyEnabled.variables?.id === k.id}
                                      aria-label={`Usar la key ${k.maskedKey ?? '••••'}`}
                                    />
                                  )}
                                  <span aria-hidden="true" className={`inline-block size-2 rounded-full ${st.dot}`} />
                                  {st.texto}
                                </span>
                                {isEditing ? (
                                  <div className="flex items-center gap-1">
                                    <input
                                      type="text"
                                      maxLength={120}
                                      className="w-48 rounded-lg border bg-background px-3 py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                                      value={editingValue}
                                      onChange={e => setEditingValue(e.target.value)}
                                      aria-label="Cuenta de esta key"
                                      placeholder="correo o usuario de esta cuenta"
                                      onKeyDown={e => {
                                        if (e.key === 'Escape') { setEditingKeyId(null); setEditingValue('') }
                                        if (e.key === 'Enter') {
                                          editKey.mutate({ id: k.id!, account: editingValue.trim(), proveedor: p.nombre })
                                        }
                                      }}
                                    />
                                    <Button size="xs" variant="default" onClick={() => editKey.mutate({ id: k.id!, account: editingValue.trim(), proveedor: p.nombre })}>Guardar</Button>
                                    <Button size="xs" variant="ghost" onClick={() => { setEditingKeyId(null); setEditingValue('') }}>Cancelar</Button>
                                  </div>
                                ) : (
                                  k.id != null && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-xs"
                                      className="text-muted-foreground hover:text-destructive"
                                      aria-label="Borrar key"
                                      onClick={() => setKeyABorrar({ id: k.id!, maskedKey: k.maskedKey ?? '••••', proveedor: p.nombre })}
                                    >
                                      <Trash2 className="size-3" />
                                    </Button>
                                  )
                                )}
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                    {sinCheck ? (
                      <div className="mt-1 w-full rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-left text-xs">
                        Este proveedor no permite comprobar la key sin gastar su cuota gratis, así que no se prueba ahora.
                        Se verifica sola la primera vez que se use (por ejemplo en el paso <b>Probar</b>). Si estaba mal, la luz pasará a rojo.
                      </div>
                    ) : malas.slice(0, 1).map(k => <ErrorKey key={k.id ?? 0} k={k} proveedor={p.nombre.replace(/ \(.*\)$/, '')} />)}
                    {custom && keyActiva?.id != null && (
                      <ModelosPagados
                        key={keyActiva.id}
                        baseUrl={custom.baseUrl}
                        keyId={keyActiva.id}
                        nombre={p.nombre.replace(/ \(.*\)$/, '')}
                        abrirAlCargar={recienGuardado === p.platform}
                      />
                    )}
                    <div className="flex justify-end">
                      <PegarKey p={p} existentes={ks.length} onGuardada={custom ? () => setRecienGuardado(p.platform) : undefined} />
                    </div>
                  </td>
                </tr>
              </Fragment>
            )
          })}
        </tbody>
      </table>
    )
  }

  return (
    <>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" aria-pressed={!verPagados}
            onClick={() => { setVerPagados(false); setRecienGuardado(null) }}
            className="aria-pressed:border-emerald-500 aria-pressed:text-emerald-700 dark:aria-pressed:text-emerald-400">
            Proveedores gratis ({PROVEEDORES_FREE.length})
          </Button>
          <Button type="button" variant="outline" size="sm" aria-pressed={verPagados}
            onClick={() => setVerPagados(true)}
            className="aria-pressed:border-emerald-500 aria-pressed:text-emerald-700 dark:aria-pressed:text-emerald-400">
            Proveedores con suscripción ({PAGADOS.length})
          </Button>
        </div>
        {verPagados ? (
          <div className="overflow-hidden rounded-xl border">
            <div className="flex flex-wrap items-baseline justify-between gap-2 bg-muted/40 px-3 py-2">
              <span className="text-xs font-semibold uppercase tracking-wide">Con suscripción</span>
              <span className="text-xs text-muted-foreground">Se cobran por uso. Con «Primero las keys de pago» el router las usa antes que las gratis.</span>
            </div>
            {renderTabla(pagadosOrdenados)}
          </div>
        ) : (
          <>
            <input value={filtroFree} onChange={e => setFiltroFree(e.target.value)} placeholder="Buscar proveedor gratis…"
              aria-label="Buscar proveedor gratis"
              className="w-full rounded-lg border bg-background px-3 py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50" />
            <div className="overflow-hidden rounded-xl border">
              <div className="flex flex-wrap items-baseline justify-between gap-2 bg-muted/40 px-3 py-2">
                <span className="text-xs font-semibold uppercase tracking-wide">Top 10 Free</span>
                <span className="text-xs text-muted-foreground">Los 10 gratis que mejor funcionan (últimos 7 días)</span>
              </div>
              {renderTabla(top10Items)}
            </div>
            <div className="overflow-hidden rounded-xl border">
              <div className="flex flex-wrap items-baseline justify-between gap-2 bg-muted/40 px-3 py-2">
                <span className="text-xs font-semibold uppercase tracking-wide">Free</span>
                <span className="text-xs text-muted-foreground">{restoBase.length} proveedores gratis más</span>
              </div>
              {renderTabla(restoItems)}
              {!filtroFree && restoFiltrados.length > FREE_VISIBLES && (
                <button type="button" onClick={() => setVerTodosFree(v => !v)}
                  className="w-full border-t px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/40 hover:text-foreground">
                  {verTodosFree ? 'Mostrar menos' : `Ver todos los gratis (${restoFiltrados.length})`}
                </button>
              )}
            </div>
            {filtroFree && top10Items.length === 0 && restoFiltrados.length === 0 && (
              <div className="rounded-xl border px-3 py-2 text-xs text-muted-foreground">Ningún proveedor coincide con “{filtroFree}”.</div>
            )}
          </>
        )}
      </div>
      <ConfirmarBorrarKey
        open={keyABorrar !== null}
        onOpenChange={(open) => { if (!open) setKeyABorrar(null) }}
        maskedKey={keyABorrar?.maskedKey}
        proveedor={keyABorrar?.proveedor}
        pending={borrarKey.isPending}
        onConfirm={() => {
          if (keyABorrar) borrarKey.mutate({ id: keyABorrar.id, proveedor: keyABorrar.proveedor })
        }}
      />
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <Luz estado={{ color: 'verde', texto: 'Funciona' }} />
        <Luz estado={{ color: 'naranja', texto: 'Falta o comprobando' }} />
        <Luz estado={{ color: 'rojo', texto: 'Error o límite: revisa la key' }} />
      </p>
    </>
  )
}

export function LabcronSetupWizard({ onFinish }: { onFinish: () => void }) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  // El paso se recuerda: "Ir a Claves" sale de esta página y al volver sigue donde iba.
  const [paso, setPasoState] = useState(() => {
    try { const n = Number(localStorage.getItem(STEP_KEY)); return Number.isInteger(n) && n > 0 && n < 6 ? n : 0 } catch { return 0 }
  })
  const setPaso = (f: (p: number) => number) => setPasoState(p => {
    const n = f(p); try { localStorage.setItem(STEP_KEY, String(n)) } catch { /* ignore */ } return n
  })
  const [prueba, setPrueba] = useState<{ estado: 'nada' | 'probando' | 'ok' | 'error'; texto?: string; modelo?: string }>({ estado: 'nada' })

  const { data: keys } = useQuery<Key[]>({ queryKey: ['keys'], queryFn: () => apiFetch('/api/keys'), refetchInterval: paso === 1 ? 4000 : false })
  const { data: routing } = useQuery<Routing>({ queryKey: ['fallback', 'routing'], queryFn: () => apiFetch('/api/fallback/routing') })
  const { data: keyData } = useQuery<{ apiKey: string }>({ queryKey: ['unified-key'], queryFn: () => apiFetch('/api/settings/api-key') })

  // Fetch the active profile and profile list to show the active profile name in the 'By profile' strategy.
  const { data: activeProfile } = useQuery<{ activeProfileId: number | null }>({
    queryKey: ['profiles', 'active'],
    queryFn: () => apiFetch('/api/profiles/active'),
  })
  const { data: profilesData } = useQuery<{ id: number; name: string; type: string }[]>({
    queryKey: ['profiles'],
    queryFn: () => apiFetch('/api/profiles'),
  })
  const profiles = Array.isArray(profilesData) ? profilesData : undefined
  const defaultProfileName = profiles?.find(p => p.type === 'default')?.name
  const activeProfileId = activeProfile?.activeProfileId ?? null
  const byProfileName = profiles
    ? (activeProfileId != null
        ? profiles.find(p => p.id === activeProfileId)?.name ?? defaultProfileName
        : defaultProfileName ?? 'Default')
    : undefined

  const estrategia = useMutation({
    mutationFn: (strategy: string) => apiFetch('/api/fallback/routing', { method: 'PUT', body: JSON.stringify({ strategy }) }),
    onSuccess: (_data, strategy) => {
      void queryClient.invalidateQueries({ queryKey: ['fallback', 'routing'] })
      toast.success(`Estrategia ${t(`strategies.${TKEY_ESTRATEGIA[strategy] ?? strategy}`)} activada`)
    },
    onError: () => toast.error('No se pudo guardar la estrategia. Inténtalo de nuevo.'),
  })

  const reales = (Array.isArray(keys) ? keys : []).filter(k => !k.keyless)
  const proveedores = new Set(reales.map(k => k.platform ?? '')).size
  const apiKey = keyData?.apiKey ?? ''
  const nombreEstrategia = (key: string | undefined) => (key ? t(`strategies.${TKEY_ESTRATEGIA[key] ?? key}`) : '—')
  const comando = `bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh clave ${apiKey || 'freellmapi-TU-CLAVE'}`

  async function probar() {
    setPrueba({ estado: 'probando' })
    try {
      const r = await fetch('/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model: 'auto', messages: [{ role: 'user', content: 'Responde solo: Labcron funciona' }], max_tokens: 30 }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j?.error?.message ?? `HTTP ${r.status}`)
      setPrueba({ estado: 'ok', texto: j?.choices?.[0]?.message?.content ?? '(sin texto)', modelo: j?.model })
    } catch (e) {
      setPrueba({ estado: 'error', texto: e instanceof Error ? e.message : String(e) })
    }
  }

  function terminar() { setSetupCompleted(true); onFinish() }

  const puedeSeguir = paso !== 1 || reales.length > 0

  return (
    <section className="mx-auto w-full max-w-2xl rounded-3xl border bg-card p-6 sm:p-8">
      {/* Pasos: dónde estás y cuánto falta */}
      <ol className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" aria-label="Pasos">
        {PASOS.map((p, i) => (
          <li key={p} className="flex items-center gap-2">
            <span className={`grid size-6 place-items-center rounded-full text-[11px] font-semibold tabular-nums ${
              i < paso ? 'bg-foreground text-background' : i === paso ? 'border-2 border-foreground' : 'border text-muted-foreground'}`}>
              {i < paso ? <Check className="size-3" /> : i + 1}
            </span>
            <span className={i === paso ? 'font-medium' : 'text-muted-foreground'}>{p}</span>
            {i < PASOS.length - 1 && <span className="text-muted-foreground">·</span>}
          </li>
        ))}
      </ol>

      <div className="min-h-[260px] space-y-4">
        {paso === 0 && (<>
          <h2 className="text-xl font-semibold">Configura Labcron en 5 pasos</h2>
          <p className="text-sm text-muted-foreground">
            Labcron junta los planes gratis de muchos proveedores de IA en una sola dirección y cambia de proveedor
            cuando uno se agota. Te guiamos solo por lo necesario: <b className="text-foreground">todo lo demás ya viene configurado</b>.
          </p>
          <ul className="space-y-2 text-sm">
            <li>1. Conectar proveedores gratis (tus keys).</li>
            <li>2. Elegir cómo se reparten las peticiones.</li>
            <li>3. Copiar tu clave para el orquestador.</li>
            <li>4. Probar que responde.</li>
          </ul>
        </>)}

        {paso === 1 && (<>
          <h2 className="text-xl font-semibold">Conecta tus proveedores de IA</h2>
          <p className="text-sm text-muted-foreground">
            Cada key suma su cuota: mientras más proveedores, más tokens. Saca la key en la web del proveedor
            (<b className="text-foreground">Sacar key</b>) y pégala aquí con <b className="text-foreground">Pegar key</b>. Empieza por los gratis de arriba; luego suma más.
          </p>
          <ProveedoresPasoAPaso keys={keys} />
          <p className="text-xs text-muted-foreground">
            Algunos proveedores gratis que no piden key ya vienen activados. Si la web de un proveedor no abre o dice
            “Access denied”, usa otro: con tres cualquiera basta.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/50 px-4 py-3 text-sm">
            <span className="tabular-nums">
              {reales.length > 0
                ? <><Check className="mr-1 inline size-4" />{reales.length} key{reales.length === 1 ? '' : 's'} de {proveedores} proveedor{proveedores === 1 ? '' : 'es'} conectada{reales.length === 1 ? '' : 's'}</>
                : 'Aún no hay keys conectadas'}
            </span>
            <Link to="/keys" className={buttonVariants({ size: 'sm', variant: 'outline' })}>Ir a Claves</Link>
          </div>
        </>)}

        {paso === 2 && (<>
          <h2 className="text-xl font-semibold">¿Cómo se reparten las peticiones?</h2>
          <p className="text-sm text-muted-foreground">
            Recomendamos <b className="text-foreground">{t('strategies.manual')} ({t('modelConfig.rankingName')})</b>: usa primero los modelos más capaces según el ranking; o <b className="text-foreground">{t('strategies.labcron')}</b>: elige por ti en cada pedido y aprende de los resultados. Ambas saltan al siguiente proveedor si uno falla o se agota. Puedes cambiarlo después en el panel completo.
          </p>
          <div className="space-y-2">
            {ESTRATEGIAS.map(s => {
              const activa = routing?.strategy === s.key
              return (
                <div key={s.key} className="flex flex-wrap items-center gap-3 rounded-xl border p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">
                      {t(`strategies.${s.tKey}`)}
                      {s.key === 'priority' && byProfileName ? ` (${byProfileName === defaultProfileName ? t('modelConfig.rankingName') : byProfileName})` : ''}
                      {s.recommended && (
                        <span className="ml-1 rounded-full bg-muted px-2 py-0.5 text-[11px]">{t('strategies.recommended')}</span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {t(`strategies.${s.tKey}Blurb`)}
                      {s.key === 'priority' && (
                        <Link to="/perfiles-modelos" className="underline underline-offset-2"> {t('nav.modelConfig')}</Link>
                      )}
                    </div>
                  </div>
                  {activa
                    ? <span className="inline-flex items-center gap-1 text-sm font-medium"><Check className="size-4" /> Activada</span>
                    : <Button size="sm" disabled={estrategia.isPending} onClick={() => estrategia.mutate(s.key)}>
                        {estrategia.isPending && <Loader2 className="size-3.5 animate-spin" />} Usar
                      </Button>}
                </div>
              )
            })}
          </div>
          {routing?.strategy && !ESTRATEGIAS.some(s => s.key === routing.strategy) && (
            <p className="text-sm">Estrategia actual: <b className="text-foreground">{nombreEstrategia(routing.strategy)}</b></p>
          )}
        </>)}

        {paso === 3 && (<>
          <h2 className="text-xl font-semibold">Tu clave unificada</h2>
          <p className="text-sm text-muted-foreground">
            Es la única clave que usan tus programas y el orquestador. No la compartas.
          </p>
          <CopyBox value={apiKey} label="Clave copiada" display={apiKey ? `${apiKey.slice(0, 14)}••••••••${apiKey.slice(-4)}` : 'cargando…'} />
          <p className="text-sm">Para conectar el <b>Orquestador Labcron</b>, copia este comando y pégalo en Git Bash o en Claude Code (con <code className="font-mono">!</code> adelante):</p>
          <CopyBox value={comando} label="Comando copiado" display={comando.replace(apiKey, apiKey ? `${apiKey.slice(0, 14)}…` : apiKey)} />
        </>)}

        {paso === 4 && (<>
          <h2 className="text-xl font-semibold">Prueba que responde</h2>
          <p className="text-sm text-muted-foreground">Mandamos una pregunta corta a tu grupo de modelos gratis.</p>
          <Button onClick={() => void probar()} disabled={prueba.estado === 'probando' || !apiKey}>
            {prueba.estado === 'probando' && <Loader2 className="size-4 animate-spin" />} Probar ahora
          </Button>
          {prueba.estado === 'ok' && (
            <div className="rounded-xl border p-4 text-sm">
              <div className="mb-1 inline-flex items-center gap-1 font-medium"><Check className="size-4" /> Funciona</div>
              <div className="text-muted-foreground">Respuesta: “{prueba.texto}”{prueba.modelo ? ` · modelo ${prueba.modelo}` : ''}</div>
            </div>
          )}
          {prueba.estado === 'error' && (
            <div className="rounded-xl border border-destructive/50 p-4 text-sm">
              <div className="font-medium text-destructive">No respondió</div>
              <div className="text-muted-foreground">{prueba.texto}. Revisa que tus keys funcionen en Claves (botón Probar) y vuelve a intentar.</div>
            </div>
          )}
        </>)}

        {paso === 5 && (<>
          <h2 className="text-xl font-semibold">¡Listo! Labcron está configurado</h2>
          <ul className="space-y-2 text-sm">
            <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0" /> {reales.length} key{reales.length === 1 ? '' : 's'} de proveedores conectada{reales.length === 1 ? '' : 's'}</li>
            <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0" /> Estrategia: {nombreEstrategia(routing?.strategy)}</li>
            <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0" /> Clave lista para el orquestador</li>
          </ul>
          <p className="text-sm text-muted-foreground">
            En Claude Code escribe <code className="font-mono">/orquestar-agentes &lt;lo que quieres&gt;</code>. Ahora verás el panel
            completo: presupuesto de tokens, orden de modelos y opciones avanzadas.
          </p>
        </>)}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <button type="button" onClick={terminar} className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
          Saltar y ver el panel completo
        </button>
        <div className="flex gap-2">
          {paso > 0 && <Button variant="outline" onClick={() => setPaso(p => p - 1)}><ArrowLeft className="size-4" /> Atrás</Button>}
          {paso < PASOS.length - 1
            ? <Button disabled={!puedeSeguir} onClick={() => setPaso(p => p + 1)} title={puedeSeguir ? undefined : 'Agrega al menos una key para seguir'}>
                {paso === 0 ? 'Empezar' : 'Siguiente'} <ArrowRight className="size-4" />
              </Button>
            : <Button onClick={terminar}>Ver panel completo <ArrowRight className="size-4" /></Button>}
        </div>
      </div>
    </section>
  )
}
