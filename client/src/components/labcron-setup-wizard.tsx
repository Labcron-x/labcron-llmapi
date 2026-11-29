import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Check, Copy, ExternalLink, Loader2 } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { copyText } from '@/lib/clipboard'
import { toast } from '@/lib/toast'
import { Button, buttonVariants } from '@/components/ui/button'

// Asistente de configuración de Labcron: guía paso a paso al entrar a Modelos hasta que se termina.
// Muestra una sola decisión por pantalla y deja el resto en los valores predeterminados; al terminar
// (o con "Saltar"), la página muestra el panel completo. Se puede volver a abrir desde el panel.
const DONE_KEY = 'labcron.setup.completed'
const STEP_KEY = 'labcron.setup.step'

export function setupCompleted(): boolean {
  try { return localStorage.getItem(DONE_KEY) === '1' } catch { return false }
}
export function setSetupCompleted(done: boolean) {
  try { if (done) localStorage.setItem(DONE_KEY, '1'); else localStorage.removeItem(DONE_KEY); localStorage.removeItem(STEP_KEY) } catch { /* ignore */ }
}

type Proveedor = { nombre: string; url: string; para: string; nota?: string }
const GRUPOS: { titulo: string; detalle: string; items: Proveedor[] }[] = [
  {
    titulo: 'Principales',
    detalle: 'Los modelos más conocidos.',
    items: [
      { nombre: 'ChatGPT (OpenAI)', url: 'https://platform.openai.com/api-keys', para: 'GPT, el más usado',
        nota: 'De pago: la API se cobra aparte de la suscripción ChatGPT Plus. Se agrega como modelo personalizado (ver abajo).' },
      { nombre: 'Gemini (Google AI Studio)', url: 'https://aistudio.google.com/apikey', para: 'gratis · textos largos e imágenes' },
    ],
  },
  {
    titulo: 'Más proveedores',
    detalle: 'Cuota gratis con tu cuenta; cada key suma tokens.',
    items: [
      { nombre: 'Groq', url: 'https://console.groq.com/keys', para: 'muy rápido, código' },
      { nombre: 'Cerebras', url: 'https://cloud.cerebras.ai', para: 'modelos grandes y rápidos' },
      { nombre: 'Mistral', url: 'https://console.mistral.ai', para: 'código (Codestral)' },
      { nombre: 'NVIDIA', url: 'https://build.nvidia.com', para: 'modelos abiertos' },
    ],
  },
  {
    titulo: 'Free',
    detalle: 'Modelos gratuitos de respaldo.',
    items: [
      { nombre: 'OpenRouter', url: 'https://openrouter.ai/keys', para: 'decenas de modelos :free' },
    ],
  },
]

const PASOS = ['Bienvenida', 'Proveedores', 'Estrategia', 'Tu clave', 'Probar', 'Listo'] as const

type Key = { keyless?: boolean; platform?: string }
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

export function LabcronSetupWizard({ onFinish }: { onFinish: () => void }) {
  const queryClient = useQueryClient()
  // El paso se recuerda: "Ir a Claves" sale de esta página y al volver sigue donde iba.
  const [paso, setPasoState] = useState(() => {
    try { const n = Number(localStorage.getItem(STEP_KEY)); return Number.isInteger(n) && n > 0 && n < 6 ? n : 0 } catch { return 0 }
  })
  const setPaso = (f: (p: number) => number) => setPasoState(p => {
    const n = f(p); try { localStorage.setItem(STEP_KEY, String(n)) } catch { /* ignore */ } return n
  })
  const [prueba, setPrueba] = useState<{ estado: 'nada' | 'probando' | 'ok' | 'error'; texto?: string; modelo?: string }>({ estado: 'nada' })

  const { data: keys } = useQuery<Key[]>({ queryKey: ['keys'], queryFn: () => apiFetch('/api/keys'), refetchInterval: paso === 1 ? 5000 : false })
  const { data: routing } = useQuery<Routing>({ queryKey: ['fallback', 'routing'], queryFn: () => apiFetch('/api/fallback/routing') })
  const { data: keyData } = useQuery<{ apiKey: string }>({ queryKey: ['unified-key'], queryFn: () => apiFetch('/api/settings/api-key') })

  const estrategia = useMutation({
    mutationFn: () => apiFetch('/api/fallback/routing', { method: 'PUT', body: JSON.stringify({ strategy: 'smartest' }) }),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ['fallback', 'routing'] }); toast.success('Estrategia Inteligente activada') },
    onError: () => toast.error('No se pudo guardar la estrategia. Inténtalo de nuevo.'),
  })

  const reales = (Array.isArray(keys) ? keys : []).filter(k => !k.keyless)
  const proveedores = new Set(reales.map(k => k.platform ?? '')).size
  const apiKey = keyData?.apiKey ?? ''
  const esInteligente = routing?.strategy === 'smartest'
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
            Cada key suma su cuota: mientras más proveedores, más tokens. Saca la key en la web del proveedor y
            agrégala en <b className="text-foreground">Claves → Añadir clave</b>. Empieza por ChatGPT y Gemini; luego suma más.
          </p>
          <div className="space-y-3">
            {GRUPOS.map(g => (
              <div key={g.titulo} className="overflow-hidden rounded-xl border">
                <div className="flex flex-wrap items-baseline justify-between gap-2 bg-muted/40 px-3 py-2">
                  <span className="text-xs font-semibold uppercase tracking-wide">{g.titulo}</span>
                  <span className="text-xs text-muted-foreground">{g.detalle}</span>
                </div>
                <table className="w-full text-sm">
                  <tbody>
                    {g.items.map(p => (
                      <tr key={p.nombre} className="border-t align-top">
                        <td className="px-3 py-2 font-medium">
                          {p.nombre}
                          {p.nota && <div className="mt-0.5 text-xs font-normal text-muted-foreground">{p.nota}</div>}
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">{p.para}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right">
                          <a href={p.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs underline underline-offset-2">
                            Sacar key <ExternalLink className="size-3" />
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
          <details className="rounded-xl border px-4 py-3 text-sm">
            <summary className="cursor-pointer font-medium">Cómo agregar la key de ChatGPT (OpenAI)</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>Ve a <b className="text-foreground">Claves → Añadir un modelo personalizado compatible con OpenAI</b>.</li>
              <li>En <b className="text-foreground">URL base</b> pon:</li>
            </ol>
            <div className="mt-2"><CopyBox value="https://api.openai.com/v1" label="URL copiada" /></div>
            <ol start={3} className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>Pega tu key de OpenAI (empieza con <code className="font-mono">sk-</code>) y el nombre del modelo que quieras usar.</li>
              <li>Pulsa <b className="text-foreground">Probar el endpoint</b> y guarda.</li>
            </ol>
          </details>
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
            Para trabajar con agentes de código recomendamos <b className="text-foreground">Inteligente</b>: usa primero los
            modelos más capaces y salta al siguiente si uno falla o se agota. Puedes cambiarlo después en el panel completo.
          </p>
          <div className="flex flex-wrap items-center gap-3 rounded-xl border p-4">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">Inteligente <span className="ml-1 rounded-full bg-muted px-2 py-0.5 text-[11px]">Recomendado</span></div>
              <div className="text-xs text-muted-foreground">Ideal para programar y para el orquestador Labcron.</div>
            </div>
            {esInteligente
              ? <span className="inline-flex items-center gap-1 text-sm font-medium"><Check className="size-4" /> Activada</span>
              : <Button size="sm" disabled={estrategia.isPending} onClick={() => estrategia.mutate()}>
                  {estrategia.isPending && <Loader2 className="size-3.5 animate-spin" />} Usar Inteligente
                </Button>}
          </div>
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
            <li className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0" /> Estrategia: {esInteligente ? 'Inteligente' : (routing?.strategy ?? '—')}</li>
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
