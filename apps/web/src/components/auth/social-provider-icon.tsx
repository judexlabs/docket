import { cn } from '@/lib/utils.ts';

interface SocialProviderIconProps {
  provider: string;
  className?: string;
}

export function SocialProviderIcon({ provider, className }: SocialProviderIconProps) {
  const iconClass = cn('size-4 shrink-0', className);

  switch (provider) {
    case 'github':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={iconClass}>
          <path d="M12 2C6.48 2 2 6.58 2 12.23c0 4.52 2.87 8.35 6.84 9.7.5.1.68-.22.68-.49 0-.24-.01-1.05-.01-1.9-2.78.62-3.37-1.2-3.37-1.2-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.05 1.53 1.05.9 1.57 2.35 1.12 2.92.85.09-.66.35-1.12.63-1.37-2.22-.26-4.56-1.14-4.56-5.06 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.27 2.75 1.05A9.34 9.34 0 0 1 12 6.84c.85 0 1.7.12 2.5.35 1.91-1.32 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.93-2.34 4.8-4.57 5.05.36.32.68.94.68 1.9 0 1.37-.01 2.47-.01 2.8 0 .27.18.6.69.49A10.22 10.22 0 0 0 22 12.23C22 6.58 17.52 2 12 2Z" />
        </svg>
      );

    case 'google':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={iconClass}>
          <path d="M21.35 11.1h-9.18v2.73h5.51c-.24 1.43-1.03 2.64-2.2 3.45l3.55 2.76c2.07-1.91 3.26-4.73 3.26-8.08 0-.62-.06-1.22-.16-1.8l-.78-.06Z" />
          <path d="M12.17 21.5c2.97 0 5.46-.98 7.28-2.66l-3.55-2.76c-.98.66-2.24 1.06-3.73 1.06-2.87 0-5.3-1.94-6.17-4.55H2.34v2.84a10.2 10.2 0 0 0 9.83 6.07Z" />
          <path d="M6 12.59a6.1 6.1 0 0 1 0-3.9V5.85H2.34a10.22 10.22 0 0 0 0 9.58L6 12.59Z" />
          <path d="M12.17 4.14c1.61 0 3.06.56 4.2 1.65l3.15-3.15C17.62.9 15.13 0 12.17 0a10.2 10.2 0 0 0-9.83 5.85L6 8.69c.87-2.61 3.3-4.55 6.17-4.55Z" />
        </svg>
      );

    case 'discord':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={iconClass}>
          <path d="M19.54 5.34A16.5 16.5 0 0 0 15.42 4l-.5 1.02a15.2 15.2 0 0 0-5.84 0L8.58 4a16.4 16.4 0 0 0-4.13 1.35C1.84 9.25 1.13 13.06 1.48 16.82a16.7 16.7 0 0 0 5.06 2.58l1.09-1.78a10.7 10.7 0 0 1-1.7-.82l.41-.32a11.7 11.7 0 0 0 11.32 0l.42.32a10.8 10.8 0 0 1-1.71.82l1.09 1.78a16.7 16.7 0 0 0 5.07-2.58c.41-4.35-.71-8.13-2.99-11.48ZM8.73 14.52c-.99 0-1.8-.91-1.8-2.03s.79-2.03 1.8-2.03c1.01 0 1.82.91 1.8 2.03 0 1.12-.79 2.03-1.8 2.03Zm6.54 0c-.99 0-1.8-.91-1.8-2.03s.79-2.03 1.8-2.03c1.01 0 1.82.91 1.8 2.03 0 1.12-.79 2.03-1.8 2.03Z" />
        </svg>
      );

    case 'huggingface':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={iconClass}>
          <path d="M12 2.5a9.5 9.5 0 1 0 9.5 9.5A9.51 9.51 0 0 0 12 2.5Zm-3.1 7.2a1.3 1.3 0 1 1-1.3 1.3 1.3 1.3 0 0 1 1.3-1.3Zm6.2 0a1.3 1.3 0 1 1-1.3 1.3 1.3 1.3 0 0 1 1.3-1.3Zm1.6 5.65a5.35 5.35 0 0 1-9.4 0 .85.85 0 1 1 1.5-.8 3.65 3.65 0 0 0 6.4 0 .85.85 0 1 1 1.5.8Z" />
        </svg>
      );

    default:
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={iconClass}
        >
          <path d="M12 3 5 6v6c0 4.25 2.98 8.07 7 9 4.02-.93 7-4.75 7-9V6l-7-3Z" />
          <path d="m9.5 12 1.7 1.7L14.8 10" />
        </svg>
      );
  }
}
