import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogDescription,
  DialogPopup,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

export interface ConfirmarBorrarKeyProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
  maskedKey?: string
  proveedor?: string
  cantidad?: number
  pending?: boolean
}

export function ConfirmarBorrarKey({
  open,
  onOpenChange,
  onConfirm,
  maskedKey,
  proveedor,
  cantidad,
  pending = false,
}: ConfirmarBorrarKeyProps) {
  const [texto, setTexto] = useState('')
  const confirmado = texto.trim() === 'BORRAR'

  function cerrar() {
    setTexto('')
    onOpenChange(false)
  }

  function handleOpenChange(next: boolean) {
    if (!next) setTexto('')
    onOpenChange(next)
  }

  function confirmar() {
    if (!confirmado || pending) return
    setTexto('')
    onConfirm()
  }

  const esLote = cantidad !== undefined
  const descripcion = esLote
    ? `Vas a borrar ${cantidad} ${cantidad === 1 ? 'key' : 'keys'}${proveedor ? ` de ${proveedor}` : ''}.`
    : `Vas a borrar la key ${maskedKey ?? '••••'}${proveedor ? ` de ${proveedor}` : ''}.`

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogPopup maxWidth="max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            confirmar()
          }}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <DialogTitle>Borrar key</DialogTitle>
            <DialogDescription>
              {descripcion} Esto no se puede deshacer. Escribe <strong>BORRAR</strong> para confirmar.
            </DialogDescription>
          </div>
          <Input
            autoFocus
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="BORRAR"
            aria-label="Escribe BORRAR para confirmar"
            disabled={pending}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={cerrar} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" variant="destructive" disabled={!confirmado || pending}>
              Borrar
            </Button>
          </div>
        </form>
      </DialogPopup>
    </Dialog>
  )
}
