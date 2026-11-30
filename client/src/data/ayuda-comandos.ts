export interface ComandoAyuda {
  comando: string
  que_hace: string
  ejemplo: string
  cuando_usarlo: string
}

export type SeccionAyudaId = 'orquestador' | 'labcron' | 'claude' | 'skills'

export interface SeccionAyuda {
  id: SeccionAyudaId
  titulo: string
  descripcion?: string
  comandos: ComandoAyuda[]
}

const ORQ = 'bash ~/.claude/skills/orquestar-agentes/scripts/orq.sh'
const LLM = 'bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh'

export const SECCIONES_AYUDA: SeccionAyuda[] = [
  {
    id: 'orquestador',
    titulo: 'Orquestador',
    descripcion: 'Tu configuración personal está en ~/.config/orquestar-agentes/config: ahí defines qué agente hace cada función, los modelos y la escala, los permisos (el push queda bloqueado siempre), el modo por defecto y el registro de consumo. Los adaptadores de agentes/*.sh se eligen con lanzar y consultar.',
    comandos: [
      {
        comando: `${ORQ} actualizar`,
        que_hace: 'Actualiza la skill desde main e instala lo que agregue la versión nueva.',
        ejemplo: `${ORQ} actualizar`,
        cuando_usarlo: 'Al empezar una sesión o cuando notes que la skill está desactualizada.',
      },
      {
        comando: `${ORQ} agentes [<agente>]`,
        que_hace: 'Muestra los agentes instalados, su modelo por defecto, su escala y en qué son fuertes.',
        ejemplo: `${ORQ} agentes opencode`,
        cuando_usarlo: 'Antes de repartir trabajo, para saber qué agentes tienes disponibles.',
      },
      {
        comando: `${ORQ} lanzar <agente> <ID> [modelo|-] [rama-base]`,
        que_hace: 'Crea el worktree y la rama de la tarea, lanza al agente y termina con su resumen.',
        ejemplo: `${ORQ} lanzar labcron <ID>`,
        cuando_usarlo: 'Cuando haya que implementar una tarea en un repo con un agente.',
      },
      {
        comando: `${ORQ} reintentar <ID> "<error>" [modelo|+|-] [agente]`,
        que_hace: 'Retoma la tarea con el error corregido, con otro modelo o con otro agente en el mismo worktree.',
        ejemplo: `${ORQ} reintentar <ID> "<qué falló>" +`,
        cuando_usarlo: 'Cuando un agente no terminó bien y quieres escalar o cambiar de modelo.',
      },
      {
        comando: `${ORQ} resumen <ID>`,
        que_hace: 'Muestra el resumen corto de la tarea: respuesta, commits, cambios, alertas y reporte.',
        ejemplo: `${ORQ} resumen <ID>`,
        cuando_usarlo: 'Para validar una entrega sin leer el registro completo del agente.',
      },
      {
        comando: `${ORQ} fondo lanzar <agente> <ID> [modelo|-] [rama-base]`,
        que_hace: 'Lanza una tarea en un proceso independiente que sobrevive al cierre de la sesión.',
        ejemplo: `${ORQ} fondo lanzar labcron <ID>`,
        cuando_usarlo: 'Cuando la tarea va a tardar o quieres lanzar varias en paralelo. También sirve para fondo reintentar y fondo consultar.',
      },
      {
        comando: `${ORQ} esperar-fondo [clave...] [--max SEG] [--todas]`,
        que_hace: 'Espera sin gastar tokens a que terminen las tareas en segundo plano y muestra su resultado una vez.',
        ejemplo: `${ORQ} esperar-fondo <clave>`,
        cuando_usarlo: 'Tras lanzar trabajo en segundo plano, para recoger los resultados con un plazo.',
      },
      {
        comando: `${ORQ} integrar <ID> [--sin-limpiar]`,
        que_hace: 'Fusiona la rama del agente en la rama base y limpia el worktree.',
        ejemplo: `${ORQ} integrar <ID>`,
        cuando_usarlo: 'Después de validar la tarea, para traer el trabajo a tu rama.',
      },
      {
        comando: `${ORQ} limpiar <ID>`,
        que_hace: 'Quita el worktree, la rama y los registros de la tarea.',
        ejemplo: `${ORQ} limpiar <ID>`,
        cuando_usarlo: 'Cuando ya no necesitas el trabajo de esa tarea o después de integrarla.',
      },
      {
        comando: `${ORQ} guardar "<mensaje>" [rutas...]`,
        que_hace: 'Hace commit de docs/agentes y AGENTS.md, o de las rutas que indiques.',
        ejemplo: `${ORQ} guardar "preparar orquestación"`,
        cuando_usarlo: 'Al preparar o cerrar una tarea, para dejar constancia del estado.',
      },
      {
        comando: `${ORQ} consultar <agente> "<pregunta>" [modelo] [archivos...]`,
        que_hace: 'Responde una consulta suelta sin repo e imprime solo la respuesta final.',
        ejemplo: `${ORQ} consultar labcron "<pregunta>"`,
        cuando_usarlo: 'Para investigar, resumir documentos o comparar opciones sin abrir un worktree.',
      },
      {
        comando: `${ORQ} consumo [días|todo]`,
        que_hace: 'Muestra tokens, fallos y tiempo por agente y modelo; por defecto, los últimos 7 días.',
        ejemplo: `${ORQ} consumo todo`,
        cuando_usarlo: 'Al cerrar un lote de tareas o cuando quieras saber cuánto has consumido.',
      },
      {
        comando: `${ORQ} labcron-llm`,
        que_hace: 'Muestra el estado del router Labcron LLM, la clave, OpenCode, los modelos listos y qué falta.',
        ejemplo: `${ORQ} labcron-llm`,
        cuando_usarlo: 'Para comprobar cómo está Labcron LLM antes de usar el agente labcron.',
      },
      {
        comando: `${ORQ} esperar "<qué se espera>" <plazo_seg> <comando de chequeo...>`,
        que_hace: 'Espera con plazo a que un chequeo externo termine con éxito; si vence, avisa y sale con error.',
        ejemplo: `${ORQ} esperar "deploy en el servidor" 900 <comando de chequeo>`,
        cuando_usarlo: 'Para esperar un deploy o un servicio externo sin quedar bloqueado indefinidamente.',
      },
      {
        comando: `${ORQ} esperar-gh <owner/repo> <workflow.yml> <sha> [plazo_aparecer_s=600] [plazo_total_s=1800]`,
        que_hace: 'Espera con dos plazos a que un workflow de GitHub Actions aparezca y termine para un commit.',
        ejemplo: `${ORQ} esperar-gh <owner>/<repo> <workflow.yml> <sha> 600 1800`,
        cuando_usarlo: 'Tras un merge, para esperar el CI y el despliegue con plazos definidos.',
      },
      {
        comando: `${ORQ} verificar`,
        que_hace: 'Verifica la sintaxis bash y Node, ShellCheck si está instalado y que los agentes carguen.',
        ejemplo: `${ORQ} verificar`,
        cuando_usarlo: 'Después de cambiar scripts o adaptadores de la skill.',
      },
      {
        comando: `${ORQ} nueva-skill <nombre-en-kebab> "<cuándo usarla>"`,
        que_hace: 'Crea el esqueleto de una skill nueva en skills/<nombre> desde la plantilla.',
        ejemplo: `${ORQ} nueva-skill mi-skill "<cuándo usarla>"`,
        cuando_usarlo: 'Cuando quieras añadir una skill del equipo con la estructura de las demás.',
      },
      {
        comando: `${ORQ} instalar-skills`,
        que_hace: 'Copia las skills del orquestador a ~/.claude/skills para que Claude Code las descubra.',
        ejemplo: `${ORQ} instalar-skills`,
        cuando_usarlo: 'Tras instalar o actualizar la skill, o después de crear una nueva.',
      },
    ],
  },
  {
    id: 'labcron',
    titulo: 'Labcron LLM',
    comandos: [
      {
        comando: `${LLM} instalar`,
        que_hace: 'Clona y compila el router, instala OpenCode, configura el proveedor y lo arranca.',
        ejemplo: `${LLM} instalar`,
        cuando_usarlo: 'La primera vez, si el router aún no está instalado en la computadora.',
      },
      {
        comando: `${LLM} iniciar`,
        que_hace: 'Arranca el router en segundo plano y espera a que responda.',
        ejemplo: `${LLM} iniciar`,
        cuando_usarlo: 'Cuando el router está apagado y necesitas usarlo.',
      },
      {
        comando: `${LLM} detener`,
        que_hace: 'Detiene el router.',
        ejemplo: `${LLM} detener`,
        cuando_usarlo: 'Cuando quieras apagar el router y liberar el puerto.',
      },
      {
        comando: `${LLM} panel`,
        que_hace: 'Abre el panel con la cuenta local, las keys de proveedores y la clave unificada.',
        ejemplo: `${LLM} panel`,
        cuando_usarlo: 'Para crear tu cuenta, agregar keys gratis y copiar la clave unificada.',
      },
      {
        comando: `${LLM} clave <clave>`,
        que_hace: 'Guarda la clave unificada del panel en tu configuración personal y la comprueba si el router está arriba.',
        ejemplo: `${LLM} clave freellmapi-xxxxxxxx`,
        cuando_usarlo: 'Justo después de copiar la clave unificada desde la página Keys del panel.',
      },
      {
        comando: `${LLM} configurar`,
        que_hace: 'Agrega el proveedor labcron a OpenCode e instala el comando claude-labcron.',
        ejemplo: `${LLM} configurar`,
        cuando_usarlo: 'Cuando OpenCode aún no tiene el proveedor labcron o instalaste el router a mano.',
      },
      {
        comando: `${LLM} prueba`,
        que_hace: 'Muestra el estado y hace una llamada real a /v1/chat/completions.',
        ejemplo: `${LLM} prueba`,
        cuando_usarlo: 'Después de configurar la clave y las keys, para comprobar que todo responde.',
      },
      {
        comando: `${LLM} actualizar`,
        que_hace: 'Hace git pull del router, lo recompila y lo reinicia.',
        ejemplo: `${LLM} actualizar`,
        cuando_usarlo: 'Cuando quieras traer la última versión del router o el panel no cargue bien.',
      },
      {
        comando: 'claude-labcron --continue',
        que_hace: 'Continúa la MISMA conversación de Claude Code con los modelos gratis del router al llegar al límite de Pro/Max.',
        ejemplo: 'claude-labcron --continue',
        cuando_usarlo: 'En la carpeta del proyecto, cuando se te acaben los tokens de tu suscripción y quieras seguir con el historial.',
      },
    ],
  },
  {
    id: 'claude',
    titulo: 'Claude Code básico',
    comandos: [
      {
        comando: '/help',
        que_hace: 'Muestra la ayuda de los comandos disponibles en Claude Code.',
        ejemplo: '/help',
        cuando_usarlo: 'Cuando no recuerdes qué comando usar dentro de Claude Code.',
      },
      {
        comando: '/clear',
        que_hace: 'Limpia la conversación actual y empieza una nueva.',
        ejemplo: '/clear',
        cuando_usarlo: 'Cuando el historial ya no sirve o quieres empezar de cero.',
      },
      {
        comando: '/compact',
        que_hace: 'Resume la conversación para liberar contexto y seguir trabajando.',
        ejemplo: '/compact',
        cuando_usarlo: 'Cuando la conversación se vuelve larga y quieres conservar lo importante.',
      },
      {
        comando: '/model',
        que_hace: 'Permite elegir el modelo con el que responde Claude Code.',
        ejemplo: '/model',
        cuando_usarlo: 'Cuando quieras cambiar de modelo durante la sesión.',
      },
      {
        comando: '/resume',
        que_hace: 'Reabre una conversación anterior de Claude Code.',
        ejemplo: '/resume',
        cuando_usarlo: 'Para retomar un trabajo que dejaste en otra sesión.',
      },
      {
        comando: '/init',
        que_hace: 'Crea un archivo CLAUDE.md con instrucciones para el proyecto actual.',
        ejemplo: '/init',
        cuando_usarlo: 'Al empezar en un repo, para dejar escritas las instrucciones del proyecto.',
      },
      {
        comando: '/orquestar-agentes <tarea>',
        que_hace: 'Delega la tarea en un agente de CLI para que Claude reparta, valide e integre el trabajo.',
        ejemplo: '/orquestar-agentes Lee docs/agentes/ESTADO.md y continúa con el siguiente paso.',
        cuando_usarlo: 'Cuando quieras que un agente haga el trabajo y Claude lo revise antes de integrarlo.',
      },
      {
        comando: '!',
        que_hace: 'Prefijo que ejecuta un comando de shell sin salir de Claude Code.',
        ejemplo: '! git status',
        cuando_usarlo: 'Cuando necesites verificar algo en la terminal sin abandonar la conversación.',
      },
      {
        comando: 'Lee docs/agentes/ESTADO.md y continúa',
        que_hace: 'Pide retomar una orquestación desde el siguiente paso anotado en el estado del repo.',
        ejemplo: '/orquestar-agentes Lee docs/agentes/ESTADO.md y continúa con el siguiente paso.',
        cuando_usarlo: 'Al volver a un proyecto con orquestación ya preparada, para seguir donde se dejó.',
      },
    ],
  },
  {
    id: 'skills',
    titulo: 'Skills y comandos Lab',
    descripcion: 'Estos comandos se activan en la página Skills; al activarlos quedan disponibles en Claude Code. Si no ves ninguno, actívalos allí.',
    comandos: [],
  },
]
