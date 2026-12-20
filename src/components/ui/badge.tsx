import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors whitespace-nowrap',
  {
    variants: {
      variant: {
        default: 'bg-[var(--surface-soft)] text-[var(--ink-muted)] border border-[var(--border)]',
        brand: 'bg-[var(--brand-soft)] text-[var(--brand)] border border-[var(--brand-border)]',
        amber: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30',
        emerald: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30',
        blue: 'bg-blue-500/15 text-blue-800 dark:text-blue-300 border border-blue-500/30',
        destructive: 'bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30',
        mono: 'bg-slate-900/5 dark:bg-slate-100/10 text-[var(--ink-muted)] border border-[var(--border)] font-mono',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
