import { Link } from '@tanstack/react-router';
import { Monitor, Moon, Scale, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu.tsx';

type ThemeMode = 'light' | 'dark' | 'system';

const THEME_STORAGE_KEY = 'docket-theme';

function resolveThemeClass(mode: ThemeMode) {
  if (mode === 'dark') {
    return true;
  }

  if (mode === 'light') {
    return false;
  }

  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function applyTheme(mode: ThemeMode) {
  const isDark = resolveThemeClass(mode);

  document.documentElement.classList.toggle('dark', isDark);
}

function readStoredTheme() {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);

    if (stored === 'light' || stored === 'dark' || stored === 'system') {
      return stored satisfies ThemeMode;
    }
  } catch {
    return 'system' satisfies ThemeMode;
  }

  return 'system' satisfies ThemeMode;
}

function writeStoredTheme(mode: ThemeMode) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    return;
  }
}

export function SiteHeader() {
  const [theme, setTheme] = useState<ThemeMode>('system');

  useEffect(() => {
    const initial = readStoredTheme();

    setTheme(initial);

    applyTheme(initial);

    const media = window.matchMedia('(prefers-color-scheme: dark)');

    const onChange = () => {
      if (readStoredTheme() === 'system') {
        applyTheme('system');
      }
    };

    media.addEventListener('change', onChange);

    return () => {
      media.removeEventListener('change', onChange);
    };
  }, []);

  function selectTheme(next: ThemeMode) {
    setTheme(next);

    writeStoredTheme(next);

    applyTheme(next);
  }

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-canvas/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight text-ink"
          >
            <Scale className="size-4 text-accent" aria-hidden="true" />
            <span>Docket</span>
          </Link>
          <nav aria-label="Primary" className="hidden items-center gap-4 text-sm sm:flex">
            <Link
              to="/"
              className="text-ink-muted transition-[color] hover:text-ink"
              activeProps={{ className: 'font-medium text-ink' }}
            >
              Cases
            </Link>
          </nav>
        </div>
        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Theme preference">
                <ThemeIcon className="size-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Appearance</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => selectTheme('light')}>
                <Sun className="size-4" aria-hidden="true" />
                <span>Light</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => selectTheme('dark')}>
                <Moon className="size-4" aria-hidden="true" />
                <span>Dark</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => selectTheme('system')}>
                <Monitor className="size-4" aria-hidden="true" />
                <span>System</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}
