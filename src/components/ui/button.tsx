import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 rounded-lg text-sm font-semibold transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] select-none whitespace-nowrap',
  {
    variants: {
      variant: {
        primary:
          'bg-[var(--brand)] text-white hover:bg-[var(--brand-hover)] shadow-xs',
        secondary:
          'bg-[var(--surface-soft)] text-[var(--ink)] border border-[var(--border)] hover:border-[var(--brand-border)] hover:text-[var(--brand)]',
        outline:
          'bg-[var(--card)] text-[var(--ink)] border border-[var(--border)] hover:border-[var(--brand)] hover:text-[var(--brand)]',
        ghost:
          'bg-transparent text-[var(--ink-muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]',
        destructive:
          'bg-red-600 text-white hover:bg-red-700',
      },
      size: {
        sm: 'h-8 px-2.5 text-xs',
        md: 'h-9.5 px-3.5 text-sm',
        icon: 'h-9 w-9 p-0',
      },
    },
    defaultVariants: {
      variant: 'outline',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  ),
);
Button.displayName = 'Button';
