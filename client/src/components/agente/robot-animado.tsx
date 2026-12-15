import { cn } from '@/lib/utils'

// Robot del Agente Labcron: el mismo dibujo que el ícono Bot, con los ojos que parpadean cada pocos segundos.
// Con «reducir movimiento» activado en el sistema, no se anima.
export function RobotAnimado({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"
      className={cn('robot-animado', className)} aria-hidden="true">
      <style>{`
        .robot-animado .ojo { transform-box: fill-box; transform-origin: center; animation: robot-parpadeo 4s infinite; }
        .robot-animado .antena { transform-box: fill-box; transform-origin: bottom; animation: robot-antena 4s ease-in-out infinite; }
        @keyframes robot-parpadeo { 0%, 92%, 100% { transform: scaleY(1); } 95% { transform: scaleY(0.1); } }
        @keyframes robot-antena { 0%, 100% { transform: rotate(0deg); } 50% { transform: rotate(-8deg); } }
        @media (prefers-reduced-motion: reduce) { .robot-animado .ojo, .robot-animado .antena { animation: none; } }
      `}</style>
      <path className="antena" d="M12 8V4H8" />
      <rect width="16" height="12" x="4" y="8" rx="2" />
      <path d="M2 14h2" />
      <path d="M20 14h2" />
      <path className="ojo" d="M15 13v2" />
      <path className="ojo" d="M9 13v2" />
    </svg>
  )
}