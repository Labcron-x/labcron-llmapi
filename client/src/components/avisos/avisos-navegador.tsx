import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { API_BASE, getToken } from '@/lib/api'
import { partirEventos } from '@/lib/agente-stream'
import { toast } from '@/lib/toast'

export const CLAVE_AVISOS_NAVEGADOR = 'avisos.navegador'
type Aviso = { id: number; tipo: string; titulo: string; detalle: string; ok: boolean; conversacion?: string }

// Escucha los avisos del servidor mientras el panel está abierto. Con la pestaña oculta y permiso concedido, usa las
// notificaciones del sistema; con la pestaña a la vista, un toast. Si no es la misma PC (403), no hace nada.
export function AvisosNavegador() {
  const navigate = useNavigate()
  useEffect(() => {
    let vivo = true
    let control: AbortController | null = null
    let espera = 2000
    const mostrar = (a: Aviso) => {
      const activos = (() => { try { return localStorage.getItem(CLAVE_AVISOS_NAVEGADOR) === '1' } catch { return false } })()
      if (activos && document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const n = new Notification(a.titulo, { body: a.detalle, tag: `labcron-${a.id}` })
        n.onclick = () => { window.focus(); if (a.conversacion) navigate('/playground'); n.close() }
        return
      }
      if (document.hidden) return
      const texto = a.detalle ? `${a.titulo} — ${a.detalle.slice(0, 140)}` : a.titulo
      if (a.ok) toast.info(texto)
      else toast.error(texto)
    }
    const conectar = async () => {
      while (vivo) {
        control = new AbortController()
        try {
          const token = getToken()
          const res = await fetch(`${API_BASE}/api/labcron/avisos/stream`, {
            headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: control.signal,
          })
          if (res.status === 403 || res.status === 401) return
          if (!res.ok || !res.body) throw new Error(String(res.status))
          espera = 2000
          const lector = res.body.getReader()
          const decoder = new TextDecoder()
          let bufer = ''
          for (;;) {
            const { done, value } = await lector.read()
            if (done) break
            const { eventos, resto } = partirEventos(bufer + decoder.decode(value, { stream: true }))
            bufer = resto
            for (const e of eventos) mostrar(e as unknown as Aviso)
          }
        } catch { /* Se cortó: se reintenta. */ }
        if (!vivo) return
        await new Promise(r => setTimeout(r, espera))
        espera = Math.min(espera * 2, 60_000)
      }
    }
    void conectar()
    return () => { vivo = false; control?.abort() }
  }, [navigate])
  return null
}
