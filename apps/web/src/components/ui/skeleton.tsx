import type * as React from 'react';
import { cn } from '@/lib/utils.ts';

export function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      className={cn('rounded-md bg-surface-elevated', className)}
      {...props}
    />
  );
}
