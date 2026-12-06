// El perfil de tipo 'default' se muestra como «Ranking» (T67). Su nombre real
// en la base no cambia: es el que usan `auto:<nombre>` y ProfileConnection.
export function nombreVisiblePerfil(p: { name: string; type: string }, t: (key: string) => string): string {
  return p.type === 'default' ? t('modelConfig.rankingName') : p.name
}
