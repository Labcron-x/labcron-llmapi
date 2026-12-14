import { useEffect, useState } from 'react'
import { FileText } from 'lucide-react'
import { useI18n } from '@/i18n'
import { API_BASE, getToken } from '@/lib/api'

const nombreDe = (ruta: string) => ruta.split(/[\\/]/).pop() ?? ruta
const tipoDe = (ruta: string) => {
  const ext = ruta.toLowerCase().split('.').pop() ?? ''
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return 'imagen'
  if (['mp4', 'webm', 'mov'].includes(ext)) return 'video'
  if (ext === 'pdf') return 'pdf'
  return 'otro'
}

// Muestra un archivo de la conversación: lo pide con el token y lo enseña como imagen, video, PDF o enlace de descarga.
export function ArchivoAgente({ conversacion, ruta }: { conversacion: string; ruta: string }) {
  const { t } = useI18n()
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let creada: string | null = null
    let vivo = true
    const token = getToken()
    fetch(`${API_BASE}/api/labcron/agente/archivo?conversacion=${encodeURIComponent(conversacion)}&ruta=${encodeURIComponent(ruta)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then(r => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then(b => { if (vivo) { creada = URL.createObjectURL(b); setUrl(creada) } })
      .catch(() => { if (vivo) setError(true) })
    return () => { vivo = false; if (creada) URL.revokeObjectURL(creada) }
  }, [conversacion, ruta])

  const nombre = nombreDe(ruta)
  if (error) return <p className="text-xs text-muted-foreground">{t('agent.fileUnavailable', { nombre })}</p>
  if (!url) return <p className="animate-pulse text-xs text-muted-foreground">{nombre}</p>
  const tipo = tipoDe(ruta)
  return (
    <figure className="space-y-1">
      {tipo === 'imagen' && <img src={url} alt={nombre} className="max-h-80 rounded-lg border border-border/60" />}
      {tipo === 'video' && <video src={url} controls className="max-h-80 rounded-lg border border-border/60" />}
      {tipo === 'pdf' && <iframe src={url} title={nombre} className="h-96 w-full rounded-lg border border-border/60" />}
      <figcaption className="text-xs text-muted-foreground">
        <a href={url} download={nombre} className="inline-flex items-center gap-1 underline" title={ruta}>
          <FileText className="size-3.5" />{tipo === 'otro' ? t('agent.download', { nombre }) : nombre}
        </a>
      </figcaption>
    </figure>
  )
}
