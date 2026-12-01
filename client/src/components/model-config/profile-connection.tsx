import { useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiBaseUrl } from '@/components/api-usage'
import { CopyButton } from '@/components/copy-button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useI18n } from '@/i18n'
import { apiFetch } from '@/lib/api'

interface ClientKey {
  id: number
  name: string
  enabled: boolean
  maskedKey: string
}

export function ProfileConnection({ name }: { name: string }) {
  const { t } = useI18n()
  const sourceId = useId()
  const [clientId, setClientId] = useState('')
  const [pasted, setPasted] = useState('')
  const clients = useQuery({
    queryKey: ['client-profiles'],
    queryFn: () => apiFetch<ClientKey[]>('/api/client-profiles'),
  })
  const enabledClients = clients.data?.filter(client => client.enabled) ?? []
  const client = enabledClients.find(item => String(item.id) === clientId)
  const unified = useQuery({
    queryKey: ['unified-key'],
    queryFn: () => apiFetch<{ apiKey: string }>('/api/settings/api-key'),
    enabled: !client,
  })
  const value = pasted.trim()
  // The list exposes masked credentials, so a saved client secret is pasted
  // locally. A matching suffix helps catch a key pasted for the wrong client.
  const clientKey = client && value.startsWith('sk-cp-') && value.length > 10 &&
    client.maskedKey.endsWith(value.slice(-4)) ? value : ''
  const credential = client ? clientKey : (unified.data?.apiKey ?? '')
  const config = { base_url: apiBaseUrl(), model: `auto:${name.toLowerCase()}` }
  const origin = config.base_url.replace(/\/v1\/?$/, '')
  const maskedKey = client?.maskedKey ?? (credential ? `${credential.slice(0, 8)}…` : '…')
  const error = clients.error ?? (!client ? unified.error : null)

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{t('models.codeSnippetHeading')}</h3>
        {credential && (
          <CopyButton key={`${name}:${clientId}`} className="size-8 shrink-0" label={t('common.copy')}
            text={JSON.stringify({ ...config, api_key: credential }, null, 2)} />
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={sourceId} className="text-sm">{t('agents.apiKey')}</label>
          <select id={sourceId} className="max-w-full rounded-md border bg-background px-2 py-1 text-sm"
            value={client ? clientId : ''} onChange={event => {
              setClientId(event.target.value)
              setPasted('')
            }}>
            <option value="">{t('keys.unifiedKey')}</option>
            {enabledClients.map(item => <option key={item.id} value={item.id}>{item.name} ({item.maskedKey})</option>)}
          </select>
        </div>
        {client && (
          <Input type="password" dir="ltr" autoComplete="off" value={pasted} onChange={event => setPasted(event.target.value)}
            aria-label={t('modelConfig.pasteClientKey')} placeholder={t('modelConfig.pasteClientKey')}
            aria-invalid={value.length > 0 && !clientKey} />
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
        <pre dir="ltr" className="overflow-x-auto rounded-lg bg-muted p-3 text-xs">
          <code>{JSON.stringify({ ...config, api_key: maskedKey }, null, 2)}</code>
        </pre>
        {[
          { label: t('modelConfig.howClaude'), command: (key: string) => `ANTHROPIC_BASE_URL=${origin} ANTHROPIC_AUTH_TOKEN=${key} ANTHROPIC_API_KEY= claude --model ${config.model}` },
          { label: t('modelConfig.howCodex'), command: (key: string) => `LABCRON_KEY=${key} codex --profile labcron -m ${config.model}` },
        ].map(item => (
          <div key={item.label} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-sm font-medium">
              {item.label}
              {credential && <CopyButton key={`${item.label}:${name}:${clientId}`} className="size-8 shrink-0" label={t('common.copy')} text={item.command(credential)} />}
            </div>
            <pre dir="ltr" className="overflow-x-auto rounded-lg bg-muted p-3 text-xs"><code>{item.command(maskedKey)}</code></pre>
          </div>
        ))}
        <p className="text-xs text-muted-foreground">{t('modelConfig.howCodexNote')}</p>
      </CardContent>
    </Card>
  )
}
