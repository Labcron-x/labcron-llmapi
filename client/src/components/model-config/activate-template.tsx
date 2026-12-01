import { useId, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Dialog, DialogPopup, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useI18n } from '@/i18n'
import { apiFetch, type ApiError } from '@/lib/api'

export function ActivateTemplate({ name, baseUrl, models }: { name: string; baseUrl: string; models: string[] }) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const fieldId = useId()
  const [open, setOpen] = useState(false)
  const [fields, setFields] = useState([''])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function changeOpen(next: boolean) {
    if (saving) return
    setFields([''])
    setError('')
    setOpen(next)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const keys = [...new Set(fields.map(field => field.trim()).filter(Boolean))]
    if (saving || keys.length === 0) return

    setSaving(true)
    setError('')
    let saved = 0
    try {
      for (const apiKey of keys) {
        try {
          await apiFetch('/api/keys/custom', {
            method: 'POST',
            body: JSON.stringify({ baseUrl, apiKey, label: name, models: saved === 0 ? models : undefined }),
          })
        } catch (err) {
          // A credential-only request returns 409 when this endpoint already has the key.
          if (saved === 0 || (err as ApiError).status !== 409) throw err
        }
        saved += 1
      }
      setFields([''])
      setOpen(false)
    } catch (err) {
      setFields(keys.slice(saved))
      setError(err instanceof Error ? err.message : t('common.unknownError'))
    } finally {
      for (const key of ['keys', 'health', 'fallback', 'models']) {
        void queryClient.invalidateQueries({ queryKey: [key] })
      }
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger render={<Button size="sm" />} aria-label={`${t('premium.activate')} ${name}`}>
        {t('premium.activate')}
      </DialogTrigger>
      <DialogPopup>
        <DialogTitle>{name}</DialogTitle>
        <form className="mt-4 space-y-4" onSubmit={submit}>
          {fields.map((field, index) => (
            <div key={index} className="space-y-2">
              <Label htmlFor={`${fieldId}-${index}`}>{t('agents.apiKey')}{fields.length > 1 ? ` ${index + 1}` : ''}</Label>
              <Input
                id={`${fieldId}-${index}`}
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={field}
                disabled={saving}
                onChange={event => setFields(fields.map((value, i) => i === index ? event.target.value : value))}
              />
            </div>
          ))}
          <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => setFields([...fields, ''])}>
            {t('keys.addAnotherKey')}
          </Button>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={saving} onClick={() => changeOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={saving || !fields.some(field => field.trim())}>
              {saving ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        </form>
      </DialogPopup>
    </Dialog>
  )
}
