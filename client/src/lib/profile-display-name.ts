import { useI18n } from '@/i18n'

export function nombreVisiblePerfil(p: { name: string; type: string }, t: (key: string) => string): string {
  return p.type === 'default' ? t('modelConfig.rankingName') : p.name
}

export function useNombreVisiblePerfil(p: { name: string; type: string }): string {
  const { t } = useI18n()
  return nombreVisiblePerfil(p, t)
}