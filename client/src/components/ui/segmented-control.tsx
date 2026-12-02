import { cn } from '@/lib/utils'

// The dashboard's one segmented-control idiom (pill bar with a solid active
// segment), shared by the Keys tabs and the Analytics range toggle. ModelsTabs
// renders the same visual with NavLinks for routed tabs. On a narrow screen
// the bar scrolls sideways instead of widening the page.
export interface SegmentOption<T extends string> {
  value: T
  label: string
  badge?: number
  badgeTitle?: string
}

export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  ariaLabel,
  className,
}: {
  value: T
  onValueChange: (value: T) => void
  options: SegmentOption<T>[]
  ariaLabel?: string
  className?: string
}) {
  return (
    <div role="tablist" aria-label={ariaLabel} className={cn('inline-flex max-w-full gap-1 overflow-x-auto rounded-xl border p-1 [&>button]:shrink-0', className)}>
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onValueChange(o.value)}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs transition-colors ${
            value === o.value
              ? 'bg-foreground text-background font-medium'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted'
          }`}
        >
          {o.label}
          {o.badge !== undefined && (
            <span
              title={o.badgeTitle}
              className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[10px] font-semibold leading-none tabular-nums text-white"
            >
              {o.badge}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}
