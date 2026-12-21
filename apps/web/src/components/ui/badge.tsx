import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from '@/lib/utils.ts';

export const badgeVariants = cva(
  'inline-flex w-fit shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-sm border px-2 py-0.5 text-xs font-medium tracking-tight',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-accent-solid text-accent-foreground',
        secondary: 'border-border bg-surface-elevated text-ink-muted',
        outline: 'border-border bg-transparent text-ink',
        pass: 'border-pass/30 bg-pass/10 text-pass',
        warn: 'border-warn/30 bg-warn/10 text-warn',
        accent: 'border-accent/35 bg-accent/10 text-accent-ink',
      },
    },
    defaultVariants: {
      variant: 'secondary',
    },
  },
);

type BadgeProps = React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>;

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
